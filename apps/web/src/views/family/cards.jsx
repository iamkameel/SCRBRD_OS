/**
 * The cards on a family or pupil Home (step 4 P1, S1), each about ONE child.
 *
 * Order (redesign slice 8; the role reviews' direction §2.6): one lead,
 * chosen by the match day (lib/homeLead.js leadOf: the board while his side
 * is live, the fixture, a result today), then what is asked of the reader,
 * then the quiet rest: the season, training, notices, posts. Each card is
 * drawn at its weight (parts.jsx Card: lead, standard, quiet). A card a read
 * cannot fill is not drawn — there is no "—" tile.
 */
import { useState } from "react";
import { T } from "../../design/tokens.js";
import { useLive } from "../../lib/live.js";
import { useNotifications } from "../../lib/notifications.js";
import { ReadState } from "../../ui/primitives.jsx";
import { resultText, withOpponents } from "../../lib/matchCentre.js";
import { humanDay, humanWhen } from "../../lib/format.js";
import { injuredLine } from "../../lib/injury.js";
import { fixturesOf, noticesFor, opponentOf, endOf } from "../../lib/family.js";
import { MatchCard } from "../../ui/matchCard.jsx";
import { openWords } from "../../lib/matchCard.js";
import { Action, AvailabilityBlock, BusLine, Card, Line, OpenRow, TeamSheetLine, WeatherLine } from "./parts.jsx";
import { figureStates, matchLine, seasonLine } from "../../lib/figureWords.js";
import { clockWords } from "../../lib/corrections.js";
import { readState } from "../../lib/readState.js";
import { useFold } from "./useFold.js";
import { SealMark } from "../../ui/sealMark.jsx";
import { familyMilestoneLine, familyName, honourWords, isFirst, isSealed, isWithdrawn, provenanceOf } from "../../lib/recognitionWords.js";

/**
 * The next fixture, where, how he gets there, his answer and the team sheet.
 * The answer is given here, in place (redesign slice 9; the role reviews'
 * direction §2.6 rung 5 and §3.1 to §3.2 Flow A): one tap, and the key stays
 * pressed. `onOpen` opens the fixture (P3/S3) for the bus, the map and the
 * side; `onAnswered` is told when an answer given here has been taken, so the
 * Home keeps its lead for the visit (the row does not move).
 */
export function NextFixtureCard({ child, matches, role, self = false, onOpen, onMatches, now, said = null, onRetry, weight = "lead", cardAbove = false, onAnswered = null }) {
  const next = fixturesOf(matches, child, now).upcoming[0] ?? null;
  const name = child.knownAs || child.name;
  if (!next) {
    // "No fixture is arranged" is a statement about the season. A fixtures read
    // that is still coming, failed or was refused says that instead (GA-I08):
    // a parent decides whether to get in a car on this line.
    if (said && !["ok", "empty"].includes(said.state)) {
      return (
        <Card label="Next fixture" testid="next-fixture" weight={weight}>
          <ReadState compact read={said} onRetry={onRetry} testId="next-fixture-read-state"/>
        </Card>
      );
    }
    return (
      <Card label="Next fixture" testid="next-fixture" weight={weight}>
        <Line testid="next-fixture-none">{self ? "No fixture is arranged for your side yet." : `No fixture is arranged for ${name} yet.`}</Line>
        {onMatches && <div><Action onClick={onMatches} testid="next-fixture-matches">See {self ? "your" : "the"} matches</Action></div>}
      </Card>
    );
  }
  return (
    // `cardAbove`: the captain's block leads with this same match's card (slice 8), so the fixture is said once, there.
    <Card label={cardAbove ? "Your match today" : "Next fixture"} testid="next-fixture" weight={weight}>
      {/* The match card (slice 1): his side first, both named in full, and where it stands. What the card does not
          say follows it: the bus, the weather, his answer and the side. */}
      {!cardAbove && <MatchCard size="card" match={next} ownEnd={endOf(next, child)} now={now} testid="next-fixture-title" statusTestid="next-fixture-status"/>}
      <BusLine match={next} role={role}/>
      <WeatherLine match={next} role={role}/>
      <div style={{ border: `1px solid ${T.line.normal}`, borderRadius: T.radius.md, padding: T.space.md, display: "grid", gap: T.space.sm }}>
        <AvailabilityBlock match={next} child={child} role={role} self={self} onSent={onAnswered}/>
      </div>
      {/* Q10 (Kameel, 15 Nov): the eleven on her child's next fixture. His own Home keeps to his line; his fixture draws the side. */}
      <TeamSheetLine match={next} child={child} role={role} self={self} sheet={!self}/>
      <div><Action onClick={() => onOpen(next)} testid="next-fixture-open">Open the fixture</Action></div>
    </Card>
  );
}

/**
 * His line while his side is live (§2.2), in the reader's voice (redesign slice 18, lib/figureWords.js): "You
 * made 34 off 40, not out" at the crease, or what he made once out; never another child's. Null with nothing of
 * his yet.
 * @param {{innings: any[], movedAt?: (number | null)[]}} fold  @param {any} child  @param {boolean} self
 */
function liveLineOf(fold, child, self) {
  return matchLine(fold.innings, child.id, { voice: self ? "self" : "family", movedAt: fold.movedAt, clock: clockWords });
}

/**
 * His side's match while it is live (§2.1, §1.9): the match card at its board
 * size, his side first, both scores from the one fold, the sentence and HIS
 * line, never another child's name: the scorecard and the moments are one tap
 * away, in the Match Centre (P4).
 */
export function LiveCard({ child, matches, onFollow, now, self = false, under = null }) {
  const live = fixturesOf(matches, child, now).live[0] ?? null;
  const fold = useFold(live);
  if (!live) return null;
  const end = endOf(live, child);
  return (
    // No "Live" over it: the card's own state line says so, with the dot (§2.2), once.
    // The lead whenever it is drawn (§2.6 rungs 2 and 3). `under`: what a captain keeps beside the board (question 5 (a)).
    <Card testid="live-card" weight="lead">
      <MatchCard size="board" match={live} ownEnd={end} now={now} testid="family-board" statusTestid="live-card-status"
        fold={fold.innings.length ? { innings: fold.innings, result: fold.result } : null}
        loading={fold.loading && !fold.innings.length}
        line={fold.innings.length ? liveLineOf(fold, child, self) : "The match has started. The first ball is not in yet."} lineTestid="live-card-line"
        action={{ label: openWords(live, end), testid: "live-follow", onClick: () => onFollow(live) }}/>
      {under}
    </Card>
  );
}

/** The last match in words: his line, and the result (§2.1, §6 item 2). */
export function LastMatchCard({ child, matches, onOpen, now, self = false, weight = "quiet" }) {
  const last = fixturesOf(matches, child, now).played[0] ?? null;
  const fold = useFold(last);
  if (!last) return null;
  // Provisional is said once on this card (Kameel, 9 Dec: "drop the double"): the card's own state, "Result to
  // confirm", says it; the line does not repeat it.
  const line = matchLine(fold.innings, child.id, { voice: self ? "self" : "family", movedAt: fold.movedAt, clock: clockWords });
  const result = resultText(last, fold.result, { innings: fold.innings });
  const end = endOf(last, child);
  return (
    <Card label="Last match" testid="last-match" weight={weight}>
      {fold.loading ? <Line quiet>Reading the scorecard…</Line> : (
        // The match card (slice 1): both sides with their scores, the result, and his line.
        <MatchCard size="card" match={last} ownEnd={end} now={now} statusTestid="last-match-result"
          fold={fold.innings.length ? { innings: fold.innings, result: fold.result } : null} resultSaid={result}
          line={line ? line : !result && !fold.innings.length ? "No score was recorded for this match." : null}
          lineTestid={line ? "last-match-line" : "last-match-none"} actionPrimary={weight === "lead"}
          action={{ label: openWords(last, end), testid: "last-match-open", onClick: () => onOpen(last) }}/>
      )}
    </Card>
  );
}

/**
 * This season's figures and his latest milestone (§2.1). Not drawn with neither.
 *
 * The milestone says where it came from (RECOGNITION R4, D6): once the scorer
 * has sealed it, the medal and "Rohan's first fifty · 63 v DHS · sealed by the
 * scorer, 12 Sep"; before, a dashed star and "not yet sealed by the scorer".
 * Read through recognition(), which gives a parent her own child's and nobody
 * else's. On a parent's screen his honours follow, a withdrawn one with its
 * date and "the school can say why", never the reason (D3, D4); the pupil
 * reads his own on the Passport's Honours tab.
 */
export function SeasonCard({ child, role, self = false }) {
  // Try again bumps this nonce: the same read again (slice 18's "did not load" state).
  const [nonce, setNonce] = useState(0);
  const seasonsRead = useLive("career_by_season", role, nonce);
  const seasons = seasonsRead.rows;
  const said = figureStates(self ? "self" : "family");
  const { rows: read } = useLive("recognition", role, 0, { playerId: child.id });
  const { rows: matches } = useLive("matches", role);
  // The opponent from his own end of the fixture: the server's is the host's,
  // which names his own side when the other school hosted.
  const rec = withOpponents(read, matches, (m) => opponentOf(m, child));
  const s = seasons.find((r) => r.id === child.id && r.currentSeason) ?? null;
  const miles = rec.filter((x) => x.family === "milestone");
  const m = miles[0] ?? null;
  const honours = self ? [] : rec.filter((x) => x.family === "honour");
  if (!s && !m && !honours.length) {
    // A read that failed is not a boy with no figures (slice 18): it says so, with the way back.
    if (readState(seasonsRead, { what: "his figures" }).state !== "failed") return null;
    return (
      <Card label="This season" testid="season-card" weight="quiet">
        <Line quiet testid="season-failed">{said.failed}</Line>
        <div><Action onClick={() => setNonce((n) => n + 1)} testid="season-again">Try again</Action></div>
      </Card>
    );
  }
  // Slice 18 (Kameel, 9 Dec: "Yes, voice it"): "He has made 46 runs in 2 innings · average …", the rate to two
  // places with what it rests on, and under thirty balls faced no average, only the count and "a guide, not a
  // figure" (Q12; lib/figureWords.js seasonLine).
  const voiced = s ? seasonLine(s, self ? "self" : "family") : null;
  const bits = voiced ? [voiced.bat, voiced.bowl].filter(Boolean) : [];
  const famLine = m && !self ? familyMilestoneLine(m, familyName(child), isFirst(miles, m)) : null;
  const notes = m && self ? provenanceOf(m) : [];
  return (
    <>
      {(s || m) && (
        <Card label={s?.season ? `This season · ${s.season}` : "This season"} testid="season-card" weight="quiet">
          {bits.length > 0 && <p data-testid="season-line" style={{ ...T.role.figure.sm, fontSize: "16px", color: T.content.primary, margin: 0 }}>{bits.join(" · ")}</p>}
          {s && !bits.length && <Line quiet testid="season-none">{said.none}</Line>}
          {m && (
            <Line testid="season-milestone">
              <SealMark sealed={isSealed(m)} testid="season-milestone-seal"/>{" "}
              {famLine ? famLine.line : <>{m.label}{m.opponent ? ` · v ${m.opponent}` : ""}{m.on ? ` · ${humanDay(m.on)}` : ""}</>}
              {(famLine?.note || notes.length > 0) && (
                <span data-testid="season-milestone-note" style={{ color: T.content.secondary }}> · {famLine ? famLine.note : notes.join(" · ")}</span>
              )}
            </Line>
          )}
        </Card>
      )}
      {honours.length > 0 && (
        <Card label="Honours" testid="family-honours" weight="quiet">
          {honours.map((h) => (
            <Line key={h.id ?? `${h.kind}-${h.season}`} quiet={isWithdrawn(h)}
              testid={isWithdrawn(h) ? "family-honour-withdrawn" : "family-honour"}>
              {honourWords(h, { family: true })}
            </Line>
          ))}
        </Card>
      )}
    </>
  );
}

/**
 * Unread notices about this child or about nobody in particular, last (§2.1).
 * From the notices' one store (lib/notifications.js, D17): a notice opened in
 * Notices, on this device or another, is read here too. `fresh`: Home reads them again when it opens, as the staff's
 * Today and Notices do. Without it his Home kept the count of the first screen he opened, whatever came after.
 */
export function NoticesCard({ child, role, onOpen }) {
  const { rows } = useNotifications(role, 0, { fresh: true });
  const mine = noticesFor(rows, child);
  // Never a safeguarding notice on Home (EXPERIENCE_PASS Q7): its title says a concern exists; Notices and the bell have it.
  const unread = mine.filter((n) => !n.read && n.type !== "safeguarding");
  if (!unread.length) return null;
  return (
    <Card label={`Notices · ${unread.length} unread`} testid="notices-card" weight="quiet">
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: T.space.xs }}>
        {unread.slice(0, 3).map((n) => (
          <li key={n.id} style={{ ...T.role.body, color: T.content.primary }}>{n.title}</li>
        ))}
      </ul>
      {onOpen && <div><Action onClick={onOpen} testid="notices-open">All notices</Action></div>}
    </Card>
  );
}

/**
 * What the coach and the school posted (S1, §1.2 job 6): the newest three
 * posts the reader's news read returns, his side's and his school's. A post
 * not yet sent is its author's alone and is not drawn.
 */
export function NewsCard({ child, role }) {
  const { rows } = useLive("news", role);
  // A plan is not "posted" here: it is THE PLAN on its fixture (views/family/plan.jsx), and one notice in Notices.
  const posts = rows.filter((p) => !p.draft && p.kind !== "plan" && (p.scope !== "team" || p.audience === child.team)).slice(0, 3);
  if (!posts.length) return null;
  return (
    <Card label="Posted" testid="news-card" weight="quiet">
      {posts.map((p) => (
        <div key={p.id} style={{ display: "grid", gap: "2px" }}>
          <span style={{ ...T.role.body, fontWeight: 600, color: T.content.primary }}>{p.title}</span>
          <span style={{ ...T.role.body, fontSize: "14px", color: T.content.secondary }}>{[p.audience, humanDay(p.at)].filter(Boolean).join(" · ")}</span>
        </div>
      ))}
    </Card>
  );
}

/** The next training session for his side (S1), from the noticeboard read. Not drawn without one. */
export function TrainingCard({ child, role, now }) {
  const { rows, disabled } = useLive("training", role);
  if (disabled) return null;
  const next = rows.filter((t) => t.team === child.team && t.school === child.school && !t.cancelled && t.date
    && Date.parse(`${t.date}T${t.time ?? "00:00"}:00+02:00`) >= now - 3600e3)   // date and time are SA (asTraining)
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))[0];
  if (!next) return null;
  return (
    <Card label="Training" testid="training-card" weight="quiet">
      <Line>{[humanWhen(next.date, next.time), next.venue].filter(Boolean).join(" · ")}</Line>
      {next.title && <Line quiet>{next.title}</Line>}
    </Card>
  );
}

/**
 * His open injury, in one quiet line under his name (redesign slice 8;
 * the role reviews' direction §3.2 Flow A step 3, Kameel's question 6 (a)):
 * "Injured · back Fri 4 Dec", no diagnosis, opening his Health history (his
 * parent's: his card on Family; his own: Me), where the injury's name stays.
 * The `injury_status` read, not the history's `injuries`: the server sends
 * whose, open and the return date, nothing clinical, and the line narrows it
 * to him (lib/injury.js injuredLine): nothing a team-mate's. Not drawn with
 * nothing open, with the module off, or while the read has not answered.
 */
export function InjuryLine({ child, role, onOpen }) {
  const { rows, loading, error, disabled } = useLive("injury_status", role);
  if (disabled || loading || error) return null;
  const line = injuredLine(rows, child, humanDay);
  if (!line) return null;
  return onOpen
    ? <OpenRow testid="home-injury" onClick={onOpen} aside="Health"><span style={{ ...T.role.body, color: T.content.secondary }}>{line}</span></OpenRow>
    : <Line quiet testid="home-injury">{line}</Line>;
}
