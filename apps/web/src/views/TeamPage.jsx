import { useEffect, useMemo, useState } from "react";
import { humanDay, humanWhen } from "../lib/format.js";
import { T } from "../design/tokens.js";
import { readOnce, readQuery, useLive } from "../lib/live.js";
import { signedIn } from "../lib/api.js";
import { readState } from "../lib/readState.js";
import { inningsText, seasonOptions, seasonPoints } from "../lib/sideSeason.js";
import { sidesOf } from "../lib/matchCentre.js";
import { openWords } from "../lib/matchCard.js";
import { teamParts } from "../lib/things.js";
import { requestResult } from "../lib/cockpitNav.js";
import { useLiveFoldsRead } from "../lib/liveFolds.js";
import { endOfSide, liveOfSide, matchPhases, meetings, nextOfSide, phaseBasis, phaseSplits, sideRecord, tablePlaces } from "../lib/teamPage.js";
import { Card, ReadState, SectionHeader } from "../ui/primitives.jsx";
import { MatchCard } from "../ui/matchCard.jsx";
import { liveRefreshMs } from "./matchcentre/live.js";
import { RecordBoards } from "./records.jsx";
import { SideSeason } from "./sideseason.jsx";

/** How many completed matches the results list shows (ROLE_DASHBOARDS §6: "Last 5 completed"). */
export const TEAM_RESULTS = 5;

/** A result's letter for the form line. @param {string | null} result  side_season's own word */
export const formLetter = (result) => ({ won: "W", lost: "L", tied: "T", draw: "D", no_result: "NR" })[result ?? ""] ?? null;

/**
 * The results to list, newest first, and the form line over them: the side's
 * completed matches as side_season has them, an abandoned one said and not
 * counted. Pure.
 * @param {ReturnType<typeof seasonPoints>} points  date order
 */
export function teamResults(points) {
  const newest = [...points].reverse();
  const counted = newest.filter((p) => p.result !== "abandoned");
  const shown = counted.slice(0, TEAM_RESULTS);
  const abandoned = newest.slice(0, newest.indexOf(shown[shown.length - 1]) + 1).filter((p) => p.result === "abandoned").length;
  const form = shown.map((p) => formLetter(p.result)).filter(Boolean).join(" ");
  const basis = shown.length === 0 ? null
    : `Last ${shown.length} completed, of the matches this account can read${abandoned ? `; ${abandoned} abandoned, not counted` : ""}`;
  return { shown, form, basis };
}

/** Read at render, never at import: the tokens follow the theme (design.test). */
const line = () => ({ ...T.role.body, color: T.content.secondary, margin: 0, overflowWrap: "anywhere" });
const strong = () => ({ ...T.role.title.md, color: T.content.primary, margin: 0, overflowWrap: "anywhere" });
/** Two sections side by side where there is room, one under the other on a phone; the order never changes. */
const pair = () => ({ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,400px),1fr))", gap: T.space.lg, alignItems: "start" });
const settled = (/** @type {{state: string}} */ said) => ["ok", "stale", "empty"].includes(said.state);

/** One section of the page: its heading, then what its own read says. */
function Section({ title, testid, sx = {}, children }) {
  return (
    <Card sx={{ padding: T.space.lg, minWidth: 0, ...sx }} data-testid={testid}>
      <h3 style={{ margin: `0 0 ${T.space.sm}`, ...T.role.title.md, color: T.content.primary }}>{title}</h3>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: T.space.sm }}>{children}</div>
    </Card>
  );
}

/** A 44px row or button that opens a match on its own page. */
function OpenMatch({ onClick, testid, children, block = false }) {
  return (
    <button type="button" className="os-state" data-testid={testid} onClick={onClick}
      style={{ display: block ? "grid" : "inline-flex", alignItems: "center", gap: "2px", width: block ? "100%" : undefined, minHeight: "44px",
        padding: `${T.space.sm} ${block ? T.space.md : T.space.lg}`, textAlign: "left", cursor: "pointer", background: "transparent", color: T.content.primary,
        ...(block ? { font: "inherit" } : { ...T.role.control, fontWeight: 600 }), border: `1px solid ${block ? T.line.subtle : T.line.strong}`, borderRadius: block ? T.radius.md : T.radius.pill }}>
      {children}
    </button>
  );
}

/**
 * The phases of the side's last completed matches: the `phases` read is one match's, so each is asked for, no more
 * than TEAM_RESULTS of them (the results listed above it), and added up here (lib/teamPage.js phaseSplits()).
 * @param {any[]} rows  the matches' `side_season` rows  @param {number} nonce
 */
function usePhases(rows, nonce) {
  const key = signedIn() ? rows.map((r) => r.matchId).join(",") : "";
  const [got, setGot] = useState(/** @type {{key: string, reads: any[]}} */ ({ key: "", reads: [] }));
  useEffect(() => {
    if (!key) return undefined;
    let off = false;
    Promise.all(key.split(",").map((matchId) => readOnce("phases", readQuery({ matchId }), { fresh: nonce > 0 })))
      .then((reads) => { if (!off) setGot({ key, reads }); });
    return () => { off = true; };
  }, [key, nonce]);
  const mine = got.key === key ? got.reads : [];
  const bad = mine.filter((r) => r.error || r.disabled);
  return { loading: !!key && got.key !== key, matches: mine.map((r, i) => (r.error || r.disabled ? null : matchPhases(rows[i], r.rows))).filter(Boolean),
           failed: bad.length, first: bad[0] ?? null };
}

/**
 * A TEAM'S PAGE (Stitch slice 30; EXPERIENCE_PASS §1.4, §3.5; Q11): one side, opened by its address
 * (/app/teams/<school id>.<code>, lib/things.js) inside the Team home. In order: the side and the match it is
 * playing; its record this season and its place in each table; its results; its season run rate; its phases; its
 * records; its next opponent.
 *
 * EACH SECTION STANDS ON ITS OWN READ, all of them reads other screens already make: `matches` (its live match and
 * its next), `side_season` (record, results, run rate, meetings), `league` and `competitions` (its place), `phases`
 * (one match at a time) and `record_boards`. One that is loading, empty or failed says so in its place, and the rest
 * of the page is unmoved. Every figure is the server's answer to this reader: one the read refuses is told so.
 *
 * TEAM-LEVEL, BUT FOR THE RECORDS. The record boards name their holders, and the ordered list of this season's boys is
 * the server's to send: `record_boards` sends it to the side's staff alone (db/143), never to a pupil, a parent or a
 * visitor, so nothing here hides it from anyone: it did not arrive. A pupil and a parent have no team page at all
 * (App.jsx: a persona's app opens no staff screen by address).
 *
 * The season panel is the very one the side's Stats draws (views/sideseason.jsx), so the two cannot differ.
 * Meetings come from `side_season`, not `derby_record`: that read counts only the matches this side hosted.
 *
 * @param {{ role: string, id: string, onNav: (page: string, section?: string | null) => void }} p
 */
export function TeamPage({ role, id, onNav }) {
  const parts = teamParts(id);
  if (!parts) return <div className="os-page" data-testid="team-page"><Card sx={{ padding: T.space.lg }}><p style={line()}>This address does not name a side.</p></Card></div>;
  // Keyed by the side: another side's address starts afresh, never over the last one's figures.
  return <TeamBody key={id} role={role} school={parts.school} code={parts.code} onNav={onNav}/>;
}

/** @param {{ role: string, school: string, code: string, onNav: (page: string, section?: string | null) => void }} p */
function TeamBody({ role, school, code, onNav }) {
  const [nonce, setNonce] = useState(0);
  const read = useLive("side_season", role, nonce, { schoolId: school, teamCode: code });
  const said = readState(read, { what: "the side’s completed matches" });
  const retry = () => setNonce((n) => n + 1);
  const [matchNonce, setMatchNonce] = useState(0);
  const fixtures = useLive("matches", role, matchNonce);
  const retryMatches = () => setMatchNonce((n) => n + 1);
  const matches = fixtures.rows;
  // The side's name, as the fixtures read names it where this reader reads one of its fixtures; else its code.
  const name = useMemo(() => {
    const m = matches.find((x) => endOfSide(x, school, code));
    return m ? sidesOf(m)[/** @type {"home" | "away"} */ (endOfSide(m, school, code))].full : code;
  }, [matches, school, code]);
  const { open } = seasonOptions(read.rows);
  const points = seasonPoints(read.rows, open);
  const results = teamResults(points);
  const openMatch = (/** @type {string} */ matchId) => { requestResult(matchId); onNav("matches"); };
  const season = { said, open, onRetry: retry };

  return (
    <div className="os-page" data-testid="team-page" data-team={code}>
      <SectionHeader title={name} sub={open ? `Season ${open}` : "The side, its results and its season"} color={T.content.primary}/>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: T.space.lg }}>
        <NowPlaying matches={liveOfSide(matches, school, code)} read={fixtures} onRetry={retryMatches} onOpen={openMatch}/>
        <div style={pair()}>
          <SeasonRecord {...season} points={points}/>
          <TablePlace role={role} school={school} code={code}/>
        </div>
        <div style={pair()}>
          {/* Beside the longer season panel it stays in view as that scrolls; alone in its row on a phone, it does nothing. */}
          <Section title="Results" testid="team-results" sx={{ position: "sticky", top: T.space.lg }}>
            {!settled(said) ? <ReadState read={said} compact testId="team-results-read" onRetry={retry}/>
              : results.shown.length === 0 ? <p data-testid="team-results-none" style={line()}>No completed match of this side's that this account can read, this season. A match it cannot read is not listed, and is not counted as none.</p>
              : (
                <>
                  {results.form && <p data-testid="team-form" style={strong()}>Form {results.form}</p>}
                  <p data-testid="team-results-basis" style={line()}>{results.basis}</p>
                  <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
                    {results.shown.map((p) => (
                      <li key={p.matchId} data-testid={`team-result-${p.matchId}`}>
                        <OpenMatch block onClick={() => openMatch(p.matchId)}>
                          <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, overflowWrap: "anywhere" }}>v {p.opponent ?? "the opposition"}{p.date ? ` · ${humanDay(p.date)}` : ""}</span>
                          <span style={line()}>{p.resultLine ?? "No result recorded"}{inningsText(p.forRuns, p.forWickets, p.forBalls) ? ` · ${inningsText(p.forRuns, p.forWickets, p.forBalls)}` : ""}</span>
                        </OpenMatch>
                      </li>
                    ))}
                  </ol>
                </>
              )}
          </Section>
          {/* The same panel, from the same read, as the side's Stats section (Analytics). Its own bottom margin is the grid's gap here. */}
          <div style={{ minWidth: 0, marginBottom: `calc(-1 * ${T.space.lg})` }}>
            <SideSeason role={role} team={code} players={[{ team: code, school }]}/>
          </div>
        </div>
        <Phases {...season} rows={results.shown.map((p) => read.rows.find((r) => r.matchId === p.matchId))}/>
        <div data-testid="team-records-section" style={{ minWidth: 0 }}>
          <RecordBoards role={role} school={school} side={code} testid="team-records"
            none="No record on this side's boards that this account can read. A record appears once a match of the side is verified."/>
        </div>
        <NextOpponent matches={matches} read={fixtures} onRetryMatches={retryMatches} school={school} code={code} season={season} rows={read.rows} onOpen={openMatch}/>
      </div>
    </div>
  );
}

/** The match the side is playing, as the match card says it anywhere (never "Live" once the log decides it). */
function NowPlaying({ matches, read, onRetry, onOpen }) {
  const [tick, setTick] = useState(0);
  const ids = matches.map((m) => m.id);
  const on = ids.length > 0 && signedIn();
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => { if (!document.hidden) setTick((n) => n + 1); }, liveRefreshMs());
    return () => clearInterval(t);
  }, [on]);
  const { folds, failed } = useLiveFoldsRead(ids, tick);
  const said = readState(read, { what: "the side’s fixtures" });
  if (!settled(said)) return <Section title="Now" testid="team-now"><ReadState read={said} compact testId="team-now-read" onRetry={onRetry}/></Section>;
  if (!matches.length) return <p data-testid="team-now-none" style={line()}>No match of this side is being played now.</p>;
  return (
    <Section title="Now" testid="team-now">
      {matches.map((m, i) => (
        <MatchCard key={m.id} size="board" match={m} fold={folds[m.id] ?? null} last={i === matches.length - 1} testid={`team-live-${m.id}`} statusTestid="team-live-status"
          line={failed.includes(m.id) ? "The score could not be read just now." : null} lineTestid="team-live-unread"
          action={{ label: openWords(m), onClick: () => onOpen(m.id), testid: "team-live-open" }} actionPrimary={false}/>
      ))}
    </Section>
  );
}

function SeasonRecord({ said, open, points, onRetry }) {
  const record = sideRecord(points);
  return (
    <Section title={open ? `Record, ${open}` : "Record"} testid="team-record">
      {!settled(said) ? <ReadState read={said} compact testId="team-record-read" onRetry={onRetry}/>
        : !record.words ? <p data-testid="team-record-none" style={line()}>No completed match to count yet{record.basis ? `: ${record.basis}` : ""}.</p>
        : (
          <>
            <p data-testid="team-record-words" style={strong()}>{record.words}</p>
            <p data-testid="team-record-basis" style={line()}>{record.basis}</p>
          </>
        )}
    </Section>
  );
}

/** Its place in each competition's table: the server's own rank, and what the table rests on. */
function TablePlace({ role, school, code }) {
  const [nonce, setNonce] = useState(0);
  const ladder = useLive("league", role, nonce);
  const competitions = useLive("competitions", role, nonce);
  const said = readState(ladder, { what: "the competition tables" });
  const places = tablePlaces(ladder.rows, competitions.rows, school, code);
  return (
    <Section title="Place in the table" testid="team-place">
      {!settled(said) ? <ReadState read={said} compact testId="team-place-read" onRetry={() => setNonce((n) => n + 1)}/>
        : !places.length ? <p data-testid="team-place-none" style={line()}>Not in a competition whose table this account can read.</p>
        : places.map((p) => (
          <div key={p.id} data-testid={`team-place-${p.id}`} style={{ display: "grid", gap: "2px" }}>
            <p style={{ ...line(), color: T.content.primary, fontWeight: 600 }}>{p.name}</p>
            {p.place && <p data-testid="team-place-words" style={strong()}>{p.place}</p>}
            <p style={line()}>{p.line}</p>
            {p.place && <p style={line()}>{p.basis}</p>}
          </div>
        ))}
    </Section>
  );
}

/** How the side bats, and is batted against, in the powerplay, the middle and at the death. */
function Phases({ said, rows, onRetry }) {
  const [nonce, setNonce] = useState(0);
  const got = usePhases(rows, nonce);
  const splits = phaseSplits(got.matches);
  const read = got.loading ? { loading: true, rows: [] }
    : got.failed && got.failed === rows.length ? { ...got.first, rows: [] } : { rows: [1], loading: false, error: null };
  const one = readState(read, { what: "the phases of its matches" });
  const again = () => setNonce((n) => n + 1);
  return (
    <Section title="Phases" testid="team-phases">
      {!settled(said) ? <ReadState read={said} compact testId="team-phases-read" onRetry={onRetry}/>
        : !rows.length ? <p data-testid="team-phases-none" style={line()}>No completed match to split into phases yet.</p>
        : one.state !== "ok" ? <ReadState read={one} compact testId="team-phases-read" onRetry={again}/>
        : (
          <>
            {got.failed > 0 && <ReadState compact testId="team-phases-part" onRetry={again}
              read={{ state: "partial", retry: true, sentence: `Couldn't load ${got.failed} of the ${rows.length} matches, so what is shown is incomplete.` }}/>}
            {splits.matches === 0 ? <p data-testid="team-phases-none" style={line()}>None of its last {rows.length} completed {rows.length === 1 ? "match" : "matches"} was recorded ball by ball, so there is no phase to split.</p>
              : (
                <>
                  <p data-testid="team-phases-basis" style={line()}>{phaseBasis(splits, rows.length, got.failed)}</p>
                  <div style={pair()}>
                    <PhaseList title="Batting" end="for" list={splits.for}/>
                    <PhaseList title="In the field" end="against" list={splits.against}/>
                  </div>
                </>
              )}
          </>
        )}
    </Section>
  );
}

function PhaseList({ title, end, list }) {
  if (!list.length) return null;
  return (
    <div style={{ minWidth: 0 }}>
      <h4 style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: `0 0 ${T.space.xs}` }}>{title}</h4>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {list.map((p) => (
          <li key={p.key} data-testid={`team-phase-${end}-${p.key}`} data-balls={p.balls}
            style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: `0 ${T.space.md}`, padding: `${T.space.sm} 0`, borderTop: `1px solid ${T.line.subtle}` }}>
            <span style={{ ...T.role.body, color: T.content.primary }}>{p.label}</span>
            <span style={{ ...T.role.body, color: T.content.primary, fontVariantNumeric: "tabular-nums", textAlign: "right", marginLeft: "auto" }}>
              {p.rate && <><b style={{ fontWeight: 700 }}>{p.rate}</b> an over</>}
              <span style={{ display: "block", color: T.content.secondary }}>{p.runs}/{p.wickets} · {p.count}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Whom the side plays next, when and where, and how the two have done against each other. */
function NextOpponent({ matches, read, onRetryMatches, school, code, season, rows, onOpen }) {
  const said = readState(read, { what: "the side’s fixtures" });
  const next = nextOfSide(matches, school, code, Date.now());
  const end = next ? /** @type {"home" | "away"} */ (endOfSide(next, school, code)) : "home";
  const met = next && settled(season.said) ? meetings(rows, next, end) : null;
  return (
    <Section title="Next opponent" testid="team-next">
      {!settled(said) ? <ReadState read={said} compact testId="team-next-read" onRetry={onRetryMatches}/>
        : !next ? <p data-testid="team-next-none" style={line()}>No fixture to come that this account can read.</p>
        : (
          <>
            <p data-testid="team-next-name" style={strong()}>{sidesOf(next)[end === "home" ? "away" : "home"].full}</p>
            <p data-testid="team-next-when" style={line()}>{[humanWhen(next.date, next.time), next.venue, next.overs ? `${next.overs} overs` : null].filter(Boolean).join(" · ")}</p>
            {!settled(season.said) ? <ReadState read={season.said} compact testId="team-next-met-read" onRetry={season.onRetry}/>
              : met && (
                <>
                  <p data-testid="team-next-met" style={{ ...line(), color: T.content.primary }}>{met.words}</p>
                  {met.met > 0 && <p style={line()}>{met.basis}.</p>}
                </>
              )}
            <div><OpenMatch testid="team-next-open" onClick={() => onOpen(next.id)}>Open the fixture</OpenMatch></div>
          </>
        )}
    </Section>
  );
}
