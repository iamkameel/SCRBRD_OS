/**
 * Matches — one child's side's fixtures (step 4 P2, S2), the fixture (P3,
 * S3's fixture) and the match (P4).
 *
 * One list, upcoming then played, each row carrying HIS answer or HIS line
 * (§2.1 P2). An upcoming row opens the fixture, where the answer is given
 * beside the bus time; a played row opens the Match Centre in family mode
 * (G13): his rows lit, the Analytics tab offering only him.
 *
 * §5 G7: his line on a played row is folded from that match's own log, by the
 * server (the match's card), asked as the row comes near the screen and kept
 * for the session (useFold.js useRowFold).
 */
import { humanWhen } from "../../lib/format.js";
import { PageBand } from "../../ui/pageBand.jsx";
import { useEffect, useState } from "react";
import { T } from "../../design/tokens.js";
import { useLive } from "../../lib/live.js";
import { ReadState } from "../../ui/primitives.jsx";
import { readState } from "../../lib/readState.js";
import { resultText } from "../../lib/matchCentre.js";
import { fixturesOf, opponentOf, endOf, takeFixtureDoor } from "../../lib/family.js";
import { matchLine } from "../../lib/figureWords.js";
import { clockWords } from "../../lib/corrections.js";
import { MatchView } from "../matchcentre/MatchView.jsx";
import { Icon } from "../../ui/icons.jsx";
import { MatchCard } from "../../ui/matchCard.jsx";
import { openWords } from "../../lib/matchCard.js";
import { AvailabilityBlock, Back, BusCard, Card, Line, StateChip, TeamSheetLine, Title, WeatherLine, setForOf, whenOf } from "./parts.jsx";
import { useFold, useRowFold } from "./useFold.js";
import { CaptainSection, useFixtureCaptaincy } from "./captain.jsx";
import { FixturePlan } from "./plan.jsx";
import { backTo, pageName, useCameFrom } from "../../lib/backStack.js";
import { useBackCloses } from "../../lib/steps.js";
import { againWords, useOpenAgain } from "./openAgain.js";
// SCRBRD-124 (db/70): lifts to this fixture, where a family or a pupil asks for a seat.
import { FixtureLifts } from "../lifts.jsx";

const now = () => Date.now();

/**
 * A postponed fixture (db/133): called off before play, to be replayed on a
 * date not yet set. Said in words, with the day it was set for; no answer is
 * asked for a day the fixture is not on.
 */
function PostponedChip({ testid }) {
  return (
    <span data-testid={testid} data-state="postponed" style={{ display: "inline-flex", alignItems: "center", gap: T.space.xs,
      ...T.role.body, fontSize: "14px", fontWeight: 600, color: T.content.primary }}>
      <Icon name="calendar"/>Postponed
    </span>
  );
}

/**
 * A fixture on his list (slice 1): the match card's row, his side first, the
 * whole row one tap to the fixture or the match. `aside` sits on the state
 * line's right (his answer); `line` is his own line.
 */
function Row({ m, child, testid, onOpen, aside = null, line = null, lineTestid, fold = null, resultSaid = null, last = false }) {
  const end = endOf(m, child);
  return (
    <MatchCard size="row" last={last} match={m} ownEnd={end} testid={testid} onOpen={() => onOpen(m)} openLabel={openWords(m, end)}
      aside={aside} line={line} lineTestid={lineTestid} resultSaid={resultSaid}
      fold={fold?.innings?.length ? { innings: fold.innings, result: fold.result } : null}/>
  );
}

/** An upcoming row: when, who, home or away — and his answer, as a word. */
function UpcomingRow({ m, child, role, onOpen, last = false }) {
  if (m.status === "postponed") {
    // A postponed fixture (db/133): the card says "Postponed"; the row says the day it was set for.
    return <Row m={m} child={child} last={last} testid={`fixture-row-${m.id}`} onOpen={onOpen} aside={<PostponedChip testid={`fixture-chip-${m.id}`}/>}
      line={`Was ${setForOf(m)} · new date to follow`}/>;
  }
  return <AnsweredRow m={m} child={child} role={role} onOpen={onOpen} last={last}/>;
}

/** A fixture that is on: when, who, home or away — and his answer, as a word. */
function AnsweredRow({ m, child, role, onOpen, last = false }) {
  const read = useLive("availability", role, 0, { matchId: m.id });
  const row = read.rows.find((r) => r.playerId === child.id) ?? null;
  // "No answer" is said only of a read that answered; one that is coming or
  // failed says that instead, in the chip's place (GA-I08).
  const said = readState(read, { what: "the answer" });
  const answered = ["ok", "empty"].includes(said.state);
  return (
    <Row m={m} child={child} last={last} testid={`fixture-row-${m.id}`} onOpen={onOpen}
      aside={answered ? <StateChip status={row?.status ?? null} testid={`fixture-chip-${m.id}`}/>
        : <span data-testid={`fixture-chip-${m.id}`} data-state={said.state} style={{ ...T.role.body, fontSize: "14px", fontWeight: 600, color: T.content.secondary }}>{(said.sentence ?? "").replace(/…$|\.$/, "")}</span>}/>
  );
}

/**
 * A live row: both scores and his line, from that match's own log, the one
 * read per match this list already makes of a played row (useFold.js, §5 G7),
 * re-read while the match is live.
 */
function LiveRow({ m, child, onOpen, self, last = false }) {
  const fold = useFold(m);
  // His line in the reader's voice (redesign slice 18, lib/figureWords.js): "You made …" to him, "He made …" to his parent.
  const line = matchLine(fold.innings, child.id, { voice: self ? "self" : "family", movedAt: fold.movedAt, clock: clockWords });
  return <Row m={m} child={child} last={last} testid={`live-row-${m.id}`} onOpen={onOpen} fold={fold}
    line={line} lineTestid={`live-line-${m.id}`}/>;
}

/**
 * A played row: the result and HIS line, from that match's log: its card where the match is complete, and the log itself
 * where it is over by the calendar and was never closed, which has no card.
 * No "provisional" on the line yet (Kameel, 9 Dec: "Later, in the list read"): a later change adds the result's
 * official state to the matches / match-cards read, and the row then passes it to matchLine({ provisional }).
 */
function PlayedRow(p) {
  return p.m.status === "complete" ? <CardedRow {...p}/> : <LoggedRow {...p}/>;
}
const CardedRow = (p) => { const { fold, near } = useRowFold(p.m.id); return <div ref={near}><PlayedLine {...p} fold={fold}/></div>; };
const LoggedRow = (p) => <PlayedLine {...p} fold={useFold(p.m)}/>;
function PlayedLine({ m, child, onOpen, self, last = false, fold }) {
  const line = matchLine(fold.innings, child.id, { voice: self ? "self" : "family", movedAt: fold.movedAt, clock: clockWords });
  return <Row m={m} child={child} last={last} testid={`played-row-${m.id}`} onOpen={onOpen} fold={fold} resultSaid={resultText(m, fold.result, { innings: fold.innings })}
    line={line} lineTestid={`played-line-${m.id}`}/>;
}

/**
 * The list for one child. `child` is the one the screen is about — a
 * guardian's chosen child, or the pupil himself — and `head` what sits above
 * the list (the switcher).
 */
export function ChildMatches({ child, role, self = false, head = null }) {
  // Retry bumps this nonce: the same read again, same role, same params.
  const [nonce, setNonce] = useState(0);
  const matchesRead = useLive("matches", role, nonce);
  const { rows: matches, loading, error } = matchesRead;
  const matchesSaid = readState(matchesRead, { what: "the fixture list" });
  const [open, setOpen] = useState(null);
  // A notice's "See the fixture" (redesign slice 17, lib/noticeList.js): once his own fixtures read has answered,
  // the fixture it named opens as his row would, if it is among his. Nothing is opened that his list does not hold.
  // Opened so, it was arrived at: its Back names Notices and goes back there (slice 12b); a row's is Matches.
  useEffect(() => {
    if (loading) return;
    const door = takeFixtureDoor(matches, child, now());
    if (door) setOpen({ ...door, arrived: true });
  }, [loading, matches, child]);
  const came = useCameFrom();
  const back = backTo({ here: self ? "mymatches" : "fixtures", arrived: !!open?.arrived, came, close: () => setOpen(null) });
  useBackCloses(!!open && !back.away, () => setOpen(null), { name: back.name, again: open && againWords(open.kind, open.match, child) });
  useOpenAgain(matches, [child], (match, _kid, kind) => setOpen({ kind, match }));
  if (open?.kind === "fixture") return <FixtureDetail match={open.match} child={child} role={role} self={self} onBack={back.go} backLabel={back.name}/>;
  if (open?.kind === "match") return <MatchFor match={open.match} child={child} role={role} self={self} matches={matches} onBack={back.go} backLabel={back.name}/>;
  const { live, upcoming, postponed, played } = fixturesOf(matches, child, now());
  const name = child.knownAs || child.name;
  return (
    <>
      {head}
      <PageBand picture="family" as="h1" titleTestid="matches-title" title={self ? "Your matches" : `${name}'s matches`}
        line={upcoming[0] ? humanWhen(upcoming[0].date, upcoming[0].time || null) : null}/>
      <Line quiet>{[child.schoolName, child.team].filter(Boolean).join(" · ")}</Line>
      {!["ok", "empty"].includes(matchesSaid.state) && !matches.length
        ? <ReadState compact read={matchesSaid} onRetry={() => setNonce((n) => n + 1)} testId="matches-read-state"/> : null}
      {live.length > 0 && (
        <Card label="Live now" testid="matches-live">
          {live.map((m, n) => <LiveRow key={m.id} last={n === live.length - 1} m={m} child={child} self={self} onOpen={(x) => setOpen({ kind: "match", match: x })}/>)}
        </Card>
      )}
      <Card label="Coming up" testid="matches-upcoming">
        {upcoming.length || postponed.length ? [...upcoming, ...postponed].map((m, n, all) => (
          <UpcomingRow key={m.id} last={n === all.length - 1} m={m} child={child} role={role} onOpen={(x) => setOpen({ kind: "fixture", match: x })}/>
        )) : !loading && !error && <Line quiet>{self ? "Nothing arranged for your side yet." : `Nothing arranged for ${name}'s side yet.`}</Line>}
      </Card>
      {played.length > 0 && (
        <Card label="Played" testid="matches-played">
          {played.map((m, n) => <PlayedRow key={m.id} last={n === played.length - 1} m={m} child={child} self={self} onOpen={(x) => setOpen({ kind: "match", match: x })}/>)}
        </Card>
      )}
    </>
  );
}

/**
 * The matches a child who has left his school was picked for (db/187,
 * DEPARTED_FAMILY §2, §6): his own sheet rows (`child_sheets`) among the
 * fixtures his family reads, played ones only, each opening the match as his
 * played row would. Nothing to come: he plays in none of the school's
 * fixtures now. `heading` names the card; `testid` keys it per child.
 */
export function PastMatches({ child, role, heading = "His matches", testid = "past-matches" }) {
  const [nonce, setNonce] = useState(0);
  const matchesRead = useLive("matches", role, nonce);
  const sheetsRead = useLive("child_sheets", role, nonce, { playerId: child.id });
  const [open, setOpen] = useState(/** @type {any} */ (null));
  const sheets = sheetsRead.rows.filter((r) => r.playerId === child.id).map((r) => r.matchId);
  const his = { ...child, sheets };
  const { played } = fixturesOf(matchesRead.rows, his, now());
  const said = readState(sheetsRead.error ? sheetsRead : matchesRead, { what: "his matches" });
  useBackCloses(!!open, () => setOpen(null), { name: pageName("family") });
  if (open) return <MatchFor match={open} child={his} role={role} matches={matchesRead.rows} onBack={() => setOpen(null)} backLabel="Family"/>;
  return (
    <Card label={heading} testid={testid}>
      {played.length ? played.map((m, n) => (
        <PlayedRow key={m.id} last={n === played.length - 1} m={m} child={his} onOpen={(x) => setOpen(x)}/>
      )) : ["ok", "empty"].includes(said.state) && !sheetsRead.loading && !matchesRead.loading
        ? <Line quiet testid={`${testid}-none`}>No match of his is on record.</Line>
        : <ReadState compact read={said} onRetry={() => setNonce((x) => x + 1)} testId={`${testid}-read-state`}/>}
    </Card>
  );
}

/**
 * The umpires appointed to a fixture: adults, named (§2.1 P3). The umpiring
 * duties only — a scorer can be a pupil, and a pupil is not named here.
 */
const UMPIRING = new Set(["umpire", "third_umpire", "referee"]);
function Umpires({ match, role }) {
  const { rows } = useLive("officials", role, 0, { matchId: match.id });
  const ump = rows.filter((o) => o.matchId === match.id && UMPIRING.has(o.duty));
  if (!ump.length) return null;
  return <Line quiet testid="fixture-officials">Umpires: {ump.map((o) => o.name).filter(Boolean).join(", ") || "appointed"}</Line>;
}

/**
 * P3 · Fixture — where, when, how, and the declaration. The answer is given
 * here, beside the bus time (§2.1: "the declaration belongs beside it").
 */
export function FixtureDetail({ match, child, role, self = false, onBack, backLabel = pageName("fixtures") }) {
  // SCRBRD-138: a captain's section, only for the pupil himself and only while
  // the view of this fixture is his (db/194: the marked boy alone where the
  // sheet holds a mark, else the season's captain or vice-captain). Everyone else
  // sees the fixture exactly as it was.
  const { cap } = useFixtureCaptaincy(self ? child : null, match);
  const maps = match.venue ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(match.venue)}` : null;
  const postponed = match.status === "postponed";
  return (
    <>
      {/* Back names where she came from (DESIGN_DIRECTION §2.1, slice 12b), in the menu's word: "Home" from a Home,
          "Matches" from the list, "Notices" from a notice's "See the fixture". */}
      <Back onClick={onBack}>{backLabel}</Back>
      <header style={{ display: "grid", gap: T.space.xs }} data-testid="fixture-detail" data-match={match.id}>
        <span style={{ ...T.role.label, color: T.content.secondary }}>{whenOf(match)}</span>
        <Title testid="fixture-title">v {opponentOf(match, child)} ({endOf(match, child)})</Title>
        <Line quiet testid="fixture-line">
          {[match.time ? `${match.time} start` : null, match.overs ? `${match.overs} overs` : null, match.format].filter(Boolean).join(" · ")}
        </Line>
        {match.venue && (
          <Line>
            <Icon name="map-pin"/> {match.venue}
            {maps && <> · <a href={maps} target="_blank" rel="noreferrer" aria-label={`Map of ${match.venue}`}
              style={{ color: T.content.primary, display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: "44px", minWidth: "44px", padding: "0 4px" }}>map</a></>}
          </Line>
        )}
        {postponed
          ? <p role="status" data-testid="fixture-postponed" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>
              Postponed. It stays on the calendar and will be played on a new date; you will be told when it has one.
            </p>
          : <><Umpires match={match} role={role}/><WeatherLine match={match} role={role}/></>}
      </header>
      {/* A postponed fixture has no day yet: no bus, no lift and no answer
          is asked for (db/133). They come back with its new date. */}
      {!postponed && <BusCard match={match} role={role} school={child.school}/>}
      {!postponed && <FixtureLifts match={match} child={child}/>}
      {!postponed && (
        <Card testid="fixture-availability">
          <AvailabilityBlock match={match} child={child} role={role} self={self}/>
        </Card>
      )}
      <Card label="Team sheet" testid="fixture-teamsheet">
        {/* The captain's section draws the side itself (SCRBRD-138), so his card keeps to the line. */}
        <TeamSheetLine match={match} child={child} role={role} self={self} sheet={!(self && cap)}/>
      </Card>
      {/* SCRBRD-138 phase B: the coach's plan to the side, for every boy and parent it reaches, above the captain's section. */}
      <FixturePlan match={match} child={child} role={role}/>
      {self && cap && <CaptainSection match={match} child={child} role={role} label={cap.label}/>}
    </>
  );
}

/** P4 · The match, live or past: the Match Centre in family mode (G13). */
export function MatchFor({ match, child, role, self = false, matches, onBack, backLabel = pageName("fixtures"), tab = null }) {
  // SCRBRD-138: the Captain tab, for the pupil himself while he is this match's captain of the day (db/194).
  const { cap } = useFixtureCaptaincy(self ? child : null, match);
  return (
    <MatchView match={match} role={role} onClose={onBack} matches={matches}
      focus={[child.id]} focusLabel={self ? "You" : "Your child"} backLabel={backLabel}
      captain={cap ? { label: cap.label, me: child } : null} initialTab={tab}/>
  );
}
