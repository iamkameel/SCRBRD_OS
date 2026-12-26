/**
 * THE CAPTAIN'S VIEW on the pupil's Home and fixture screen (SCRBRD-138
 * phase A; docs/design/SCRBRD-138_captains_view.md §3.2, §3.3): C1, the card
 * under his next fixture, and C2, the Captain section on the fixture.
 *
 * Switched on by one row of his own — a live captain or vice-captain honour,
 * this season, for the side he is on, at his school (lib/captain.js, §1.2) —
 * and by nothing else: no role, no flag, no capability gained. Every element
 * is drawn from a read a team-mate already holds. What it never draws (§4):
 * anybody's health, load, guideline, availability, ratings or notes, the
 * opposition's dossier, a win chance. The coach's plan (phase B) is not part
 * of the Captain section: it is PlanBlock on the fixture (views/family/
 * plan.jsx), above this section and for every boy and parent of the side, and
 * this file draws only its one line on the card (C1) and nothing in the section.
 */
import { useEffect, useState } from "react";
import { bowlingLimit } from "@scrbrd/scoring";
import { T } from "../../design/tokens.js";
import { api, signedIn } from "../../lib/api.js";
import { useLive } from "../../lib/live.js";
import { careerAverage, childRate } from "../../lib/compare.js";
import { oversOf } from "../../lib/matchCentre.js";
import { endOf, fixturesOf, opponentOf } from "../../lib/family.js";
import { bandLine, bandOfTeam, captaincyOf, currentSchoolSeason, fixtureCaptaincyOf, ordinal, pitchWords, planLine, planOf, planRead, sheetOf, termsOf } from "../../lib/captain.js";
import { dayTime } from "../../lib/nomination.js";
import { conditionsWords } from "../../scorer/conditionsLine.jsx";
import { Action, Card, Line, whenOf } from "./parts.jsx";
import { MatchCard } from "../../ui/matchCard.jsx";

/**
 * Is he the captain, for this season? `season` undefined is "the current
 * school season" (Home); a label is the fixture's own (a fixture or match
 * screen); null is "a fixture that names no season", and the gate refuses.
 * `me` null (a parent, a coach, the demonstration) never reads a thing.
 * @param {{id: string, school: string | null, team: string | null} | null} me
 */
export function useCaptaincy(me, role, season) {
  const { rows: honours, loading: l1 } = useLive("honours", role);
  const { rows: seasons, loading: l2 } = useLive("seasons", role);
  if (!me || !signedIn()) return { cap: null, loading: false };
  const label = season === undefined ? currentSchoolSeason(seasons) : season;
  return { cap: captaincyOf(honours, me, label), loading: l1 || l2 };
}

/**
 * Is he the captain of THIS match (db/194; SEASON_ROLLOVER §6.3)? The
 * fixture's Captain section and the Match Centre's Captain tab ask this, and
 * not the phone's reading of the honour: the server answers for the boy
 * himself and nobody else — the marked boy alone where the sheet holds a
 * mark, else the season's captain or vice-captain of his side. `me` null (a parent, a
 * coach, the demonstration) never asks.
 * @param {{id: string, school: string | null, team: string | null} | null} me
 * @param {any} match
 */
export function useFixtureCaptaincy(me, match) {
  const id = match?.id ?? null;
  const end = me && match ? endOf(match, me) : null;
  const [state, setState] = useState({ id: null, answer: null });
  const ask = Boolean(me && id && signedIn());
  useEffect(() => {
    if (!ask) return undefined;
    let cancelled = false;
    api(`/api/matches/${id}/captaincy`)
      .then((d) => { if (!cancelled) setState({ id, answer: d?.captaincy ?? null }); })
      .catch(() => { if (!cancelled) setState({ id, answer: null }); });
    return () => { cancelled = true; };
  }, [ask, id]);
  if (!ask) return { cap: null, loading: false };
  return { cap: state.id === id ? fixtureCaptaincyOf(state.answer, end) : null, loading: state.id !== id };
}

/** The match's frozen playing conditions, as the events read hands them to every reader of the fixture (null: none). */
export function useTerms(match) {
  const id = match?.id ?? null;
  const [terms, setTerms] = useState(null);
  useEffect(() => {
    if (!id || !signedIn()) { setTerms(null); return undefined; }
    let cancelled = false;
    api(`/api/matches/${id}/events`)
      .then((d) => { if (!cancelled) setTerms(termsOf(d?.fold)); })
      .catch(() => { if (!cancelled) setTerms(null); });
    return () => { cancelled = true; };
  }, [id]);
  return terms;
}

const DAY7 = 7 * 24 * 3600e3;
const startOf = (m) => Date.parse(m.startsAt ?? `${m.date}T${m.time ?? "00:00"}:00Z`);

// ── C1 · The Home card ─────────────────────────────────

/**
 * The fixture the card is about: his side's live one, else the next within
 * seven days (§3.2); null for neither, and the card is not drawn.
 * @param {any} me  @param {any[]} matches  @param {number} now
 */
export function captainFixture(me, matches, now) {
  const { live, upcoming } = fixturesOf(matches, me, now);
  const soon = upcoming[0] && startOf(upcoming[0]) - now <= DAY7 ? upcoming[0] : null;
  return live[0] ?? soon ?? null;
}

/**
 * Under his next fixture, only while the gate passes and a fixture of his
 * side is live or within seven days (§3.2). The label is the honour's:
 * "Vice-captain" for that kind. Names nobody on the side; the count is the
 * sheet's, not an answer anybody gave.
 *
 * Where it sits (redesign slice 8, Kameel's question 5 (a), 19 Nov): `place`
 *   "card"   C1 as designed, under his next fixture, on any day but his match day
 *   "lead"   his match day, before play: his Home leads with it, and the
 *            fixture's own match card is drawn inside it in place of the
 *            fixture line, so the match is said once (the next-fixture card
 *            under it then leaves its own out)
 *   "under"  once his match is live: inside the board's lead, under it, with no
 *            fixture line (the board says the match)
 * The content is C1's in every place, and nothing more: the label, the count
 * of the side, the plan's one line, one action. `cap` is the Home's own
 * useCaptaincy() answer, so the gate is read once.
 * @param {{ cap: any, me: any, role: string, matches: any[], now: number, place?: "card" | "lead" | "under",
 *           onOpen: (m: any, kind: "fixture" | "match") => void }} p
 */
export function CaptainCard({ cap, me, role, matches, now, onOpen, place = "card" }) {
  const next = captainFixture(me, matches, now);
  if (!cap || !next) return null;
  return <CaptainCardFor cap={cap} next={next} me={me} role={role} onOpen={onOpen} place={place} now={now}/>;
}

function CaptainCardFor({ cap, next, me, role, onOpen, place, now }) {
  const { rows: sheet } = useLive("match_squad", role, 0, { matchId: next.id });
  // Phase B (§5.3): the coach's plan for this fixture and his side, if one is live.
  const { rows: news } = useLive("news", role, 0, planRead(next.id));
  const named = sheet.filter((r) => r.side === endOf(next, me)).length;
  const plan = planOf(news, next.id, { school: me.school ?? null, team: me.team ?? null });
  return <CaptainCardView cap={cap} next={next} me={me} named={named} plan={plan} onOpen={onOpen} place={place} now={now}/>;
}

/**
 * The card, from what it was given (pure, so the test can draw it with and
 * without a plan, in each place). The plan's line is drawn only with a live
 * plan, after the count of the side; the card's one action opens the fixture,
 * where the block is, or the match once it is live. The card draws when it
 * did, so the line goes when the card goes.
 */
export function CaptainCardView({ cap, next, me, named, plan, onOpen, place = "card", now }) {
  const isLive = next.status === "live";
  const label = `${cap.label} · ${[me.schoolName, me.team].filter(Boolean).join(" ")}`;
  const body = (
    <>
      {place === "card" && (
        <p data-testid="captain-card-fixture" style={{ ...T.role.body, fontWeight: 600, color: T.content.primary, margin: 0 }}>
          v {opponentOf(next, me)} ({endOf(next, me)}) · {isLive ? "live now" : whenOf(next)}
        </p>
      )}
      {place === "lead" && <MatchCard size="card" match={next} ownEnd={endOf(next, me)} now={now ?? Date.now()} testid="captain-card-match" statusTestid="captain-card-status"/>}
      <Line quiet testid="captain-card-side">{named ? `${named} named in the side` : "The side is not out yet"}</Line>
      {plan && <Line testid="captain-card-plan">{planLine(plan)}</Line>}
      <div>
        <Action testid="captain-card-open" onClick={() => onOpen(next, isLive ? "match" : "fixture")}>
          {isLive ? "Open the match" : "Match day"}
        </Action>
      </div>
    </>
  );
  // Under the board: a part of the lead, a hairline above it, not a second card.
  if (place === "under") {
    return (
      <section data-testid="captain-card" data-place="under" aria-label={label}
        style={{ borderTop: `1px solid ${T.line.normal}`, paddingTop: T.space.md, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: T.space.sm }}>
        <h2 style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{label}</h2>
        {body}
      </section>
    );
  }
  return <Card label={label} testid="captain-card" weight={place === "lead" ? "lead" : "standard"}>{body}</Card>;
}

// ── Player of the Match, while he may name him ─────────

/** A match of his side's whose window can still be open: played, or being closed, and begun in the last five days. @param {any[]} matches @param {any} me @param {number} now */
export function namesFor(matches, me, now) {
  const { live, played } = fixturesOf(matches, me, now);
  return [...live, ...played.filter((m) => m.status === "complete")].filter((m) => startOf(m) <= now && now - startOf(m) < 5 * 24 * 3600e3).slice(0, 2);
}

/**
 * "You may name the Player of the Match", on his Home, while he may (RECOGNITION D17; Kameel, 26 Dec 2026). Drawn by
 * the server's own answer (mayNominate), the one his Captain tab's picker is drawn by, and by nothing the phone works
 * out: anybody else is answered nothing, and is shown nothing.
 * @param {{ me: any, matches: any[], now: number, onOpen: (m: any) => void }} p
 */
export function CaptainNames({ me, matches, now, onOpen }) {
  const about = namesFor(matches, me, now);
  const key = about.map((m) => `${m.id}:${m.status}`).join();
  const [may, setMay] = useState(/** @type {{ id: string, coachName: string | null, closesAt: string | null }[]} */ ([]));
  useEffect(() => {
    if (!signedIn() || !key) { setMay([]); return undefined; }
    let cancelled = false;
    Promise.all(key.split(",").map((k) => k.split(":")[0]).map((id) => api(`/api/matches/${id}/player-of-match/nomination`)
      .then((d) => (d?.captain ?? []).filter((/** @type {any} */ s) => s.mayNominate).map((/** @type {any} */ s) => ({ id, coachName: s.coachName ?? null, closesAt: s.closesAt ?? null })))
      .catch(() => [])))
      .then((r) => { if (!cancelled) setMay(r.flat()); });
    return () => { cancelled = true; };
  }, [key]);
  return may.map((s) => {
    const m = about.find((x) => x.id === s.id);
    if (!m) return null;
    const until = dayTime(s.closesAt, now);
    return (
      <Card key={s.id} testid="captain-names">
        <Line strong testid="captain-names-match">You may name the Player of the Match v {opponentOf(m, me)}</Line>
        <Line quiet testid="captain-names-how">One of your team-mates, and {s.coachName ?? "your coach"} decides.{until ? ` You have until ${until}.` : ""}</Line>
        <div><Action testid="captain-names-open" primary onClick={() => onOpen(m)}>Name him</Action></div>
      </Card>
    );
  });
}

// ── C2 · The fixture's Captain section ─────────────────

/** A titled part of the section: the heading is a real heading, so a screen reader can walk it. */
function Part({ label, children, testid }) {
  return (
    <div data-testid={testid} style={{ display: "grid", gap: T.space.xs }}>
      <h3 style={{ ...T.role.label, color: T.content.secondary, margin: 0 }}>{label}</h3>
      {children}
    </div>
  );
}

/**
 * The Captain section (§3.3), drawn under the team sheet for a boy who passes
 * the gate: the day (the frozen document's own line and the band's one rule),
 * the groundsman's report for him, the side with its places, this season's
 * figures for each name on the sheet, and where the opposition stand. A part
 * a read cannot fill is not drawn. The weather, the umpires and the bus are
 * on the fixture above it, as for every boy.
 * @param {{ match: any, child: any, role: string, label: string }} p
 */
export function CaptainSection({ match, child, role, label }) {
  const end = endOf(match, child);
  const terms = useTerms(match);
  const { rows: directives } = useLive("bowling_directives", role);
  const { rows: pitch } = useLive("pitch_report", role, 0, { matchId: match.id });
  const { rows: squad } = useLive("match_squad", role, 0, { matchId: match.id });
  const { rows: career } = useLive("career_by_season", role);
  const { rows: ladder } = useLive("league", role);

  const sheet = sheetOf(squad, end);
  const band = bandOfTeam(child.team);
  const rule = bandLine(terms ? bowlingLimit(terms.conditions, band) : null, directives.find((d) => d.ageBand === band) ?? null, band);
  const day = [match.format, match.overs ? `${match.overs} overs` : null, ...conditionsWords(terms)].filter(Boolean).join(" · ");
  const pitchLine = pitchWords(pitch.find((p) => p.matchId === match.id));

  const season = match.season ?? null;
  const figures = sheet.map((r) => {
    const s = career.find((c) => c.id === r.playerId && c.season === season);
    if (!s) return null;
    // Q12: a team-mate's rate is a child's rate too: the floor, the count always.
    const avg = careerAverage(s), econ = childRate(s.econ, s.ballsBowled);
    const bat = s.innings > 0 ? `${s.innings} inns · ${s.runs} runs · avg ${avg.held || /balls not recorded/.test(avg.text) ? avg.text : `${avg.text} (${avg.count})`}` : null;
    const bowl = s.ballsBowled > 0 ? `${oversOf(s.ballsBowled)} ov · ${s.wkts} wkts · econ ${econ.held ? econ.text : `${econ.text} (${econ.count})`}` : null;
    const line = [bat, bowl].filter(Boolean).join(" · ");
    return line ? { id: r.playerId, name: r.name, line } : null;
  }).filter(Boolean);

  const oppSchool = end === "home" ? match.awaySchoolId : match.schoolId;
  const oppTeam = end === "home" ? match.awayTeamCode : match.homeTeam;
  const opp = opponentOf(match, child);
  const standing = ladder.find((r) => oppSchool && r.school === oppSchool && r.team === oppTeam)
    ?? ladder.find((r) => String(r.name ?? "").toLowerCase() === opp.toLowerCase()) ?? null;

  return (
    <Card label={label} testid="captain-section">
      {(day || rule) && (
        <Part label="The day" testid="captain-day">
          {day && <Line testid="captain-day-line">{day}</Line>}
          {rule && <Line testid="captain-band-rule">{rule}</Line>}
        </Part>
      )}
      {pitchLine && (
        <Part label="The pitch" testid="captain-pitch"><Line>{pitchLine}</Line></Part>
      )}
      {sheet.length > 0 && (
        <Part label={`The side · ${sheet.length} named`} testid="captain-side">
          <ol data-testid="side-sheet" style={{ margin: 0, paddingLeft: T.space.xl, display: "grid", gap: "2px" }}>
            {sheet.map((r) => (
              <li key={`${r.side}-${r.playerId}`} style={{ ...T.role.body, color: T.content.primary }}>{r.name}{r.twelfth ? " (12th)" : ""}</li>
            ))}
          </ol>
        </Part>
      )}
      {figures.length > 0 && (
        <Part label={`This season · ${season}`} testid="captain-season">
          {figures.map((f) => (
            <p key={f.id} data-testid={`captain-season-${f.id}`} style={{ ...T.role.figure.sm, fontSize: "14px", color: T.content.primary, margin: 0 }}>
              {f.name} · {f.line}
            </p>
          ))}
        </Part>
      )}
      {standing && (
        <Part label={`${opp} this season`} testid="captain-opposition">
          <Line>{[standing.rank != null ? ordinal(standing.rank) : null, `W${standing.wins ?? 0} L${standing.losses ?? 0}`].filter(Boolean).join(" · ")}</Line>
        </Part>
      )}
    </Card>
  );
}
