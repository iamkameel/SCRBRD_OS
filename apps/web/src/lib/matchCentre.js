/**
 * What the Match Centre shows, worked out from a fixture row and the fold —
 * pure, so every rule here is tested without a browser
 * (apps/web/test/match-centre.test.mjs). The screens are views/matchcentre/.
 *
 * Nothing here invents a figure: every number is read off the fold
 * (@scrbrd/scoring's deriveMatch), and a thing the fold does not have is left
 * out rather than guessed.
 */
import { boundaryHit, runsOffBat, resultWords, isWicketBall, formatKind, describeResult, rateText } from "@scrbrd/scoring";
import { parseTeam, teamLabel } from "@scrbrd/policy/teams";
import { humanDateTime } from "./format.js";
import { liveSuperOverLine, matchChaseOf, superOverInPlay, superOverTitle, twoInningsPlayed } from "./superOver.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── A side's name: the whole of it where there is room, a code where not ──

/** A side's own label at the end of a name: "1st XI", "1XI", "U15A". */
const TEAM_TOKEN = /\s+((?:1st|2nd|3rd|\d+th)\s+XI|\d+XI|U\d{1,2}[A-Z]?)$/i;
const STOP = new Set(["of", "the", "and", "&"]);

/**
 * The short form of a school or club's name, when no code is on record: the
 * name itself when it is short, the first word of two, the initials of three
 * or more ("Westville Boys' High" → "WBH", as the prototype writes "WBHS").
 * @param {string} name
 */
export function nameCode(name) {
  const base = String(name ?? "").trim();
  if (base.length <= 12) return base;
  const words = base.split(/\s+/).filter((w) => !STOP.has(w.toLowerCase()));
  if (words.length >= 3) return words.map((w) => w[0]).join("").toUpperCase();
  return words[0];
}

/** "1st XI" → "1XI"; a code stays as it is. @param {string} t */
const teamShort = (t) => t.replace(/^(\d+)(?:st|nd|rd|th)\s+XI$/i, "$1XI");

/**
 * One side of a fixture, named both ways.
 * @param {{label?: string | null, schoolCode?: string | null, team?: string | null, fallback?: string | null}} s
 * @returns {{full: string, short: string}}
 */
export function sideName({ label, schoolCode, team, fallback }) {
  const full = (label ?? fallback ?? "").trim() || "—";
  const token = TEAM_TOKEN.exec(full);
  const teamPart = team ? teamShort(team) : token ? teamShort(token[1]) : "";
  const school = token ? full.slice(0, token.index) : full;
  const code = schoolCode || nameCode(school);
  const short = teamPart && code !== teamPart ? `${code} ${teamPart}` : code;
  return { full, short: short || full };
}

/**
 * Both sides of a fixture row (lib/live.js asMatch, or a demo match). The
 * full name is the school's own and the side ("Hilton College 1XI", from
 * fixture_side_label on the server); the short one is `school.code` and the
 * side ("HIL 1XI") where the reader's read returns the code, and the name's
 * own initials where it does not.
 * @param {any} m
 */
export function sidesOf(m) {
  return {
    home: sideName({ label: m?.homeLabel, schoolCode: m?.homeCode, team: m?.homeLabel ? m?.homeTeam : null, fallback: m?.homeTeam }),
    away: sideName({ label: m?.awayLabel, schoolCode: m?.awayCode, team: m?.awayLabel ? m?.awayTeamCode : null, fallback: m?.awayTeam }),
  };
}

/**
 * "Westville 1XI v Hilton 1XI": a fixture's two sides in one line, each in its full form (sidesOf), joined
 * with "v" and nothing else. "Home" and "Away" stand in only for a side with no name at all (slice 16b).
 * @param {any} m @param {"full" | "short"} [form]
 */
export function sidesLine(m, form = "full") {
  const s = sidesOf(m);
  const side = (/** @type {{full: string, short: string}} */ x, /** @type {string} */ none) => (x[form] && x[form] !== "—" ? x[form] : none);
  return `${side(s.home, "Home")} v ${side(s.away, "Away")}`;
}

/**
 * The other side of a fixture, named in full, from the reader's own end
 * (`mySide`, the matches read's my_side); null where the read does not say
 * which end is his. A fixture the other school hosts carries the host's
 * `opponent` text, which names the reader's own side: this is the side he
 * played against.
 * @param {any} m  @returns {string | null}
 */
export function otherSideOf(m) {
  if (m?.mySide !== "home" && m?.mySide !== "away") return null;
  return sidesOf(m)[m.mySide === "home" ? "away" : "home"].full;
}

/**
 * Rows that name a match and its opponent (a milestone, a personal best),
 * with the opponent read from the fixture where the reader's matches read
 * has it: the server's `opponent` is the host's, which names the boy's own
 * side when the other school hosted. A row with no such fixture is unchanged.
 * @template {{matchId?: string | null, opponent?: string | null}} R
 * `nameOf` names the other side of one fixture (otherSideOf by default, the
 * family's opponentOf for a child).
 * @param {R[]} rows  @param {any[]} matches  @param {(m: any) => string | null} [nameOf]  @returns {R[]}
 */
export function withOpponents(rows, matches, nameOf = otherSideOf) {
  if (!rows?.length || !matches?.length) return rows ?? [];
  const byId = new Map(matches.map((m) => [m.id, m]));
  return rows.map((r) => {
    const m = r?.matchId ? byId.get(r.matchId) : null;
    const o = m ? nameOf(m) : null;
    return o && o !== r.opponent ? { ...r, opponent: o } : r;
  });
}

/**
 * Which ends of the fixture a name names: the home side's when it is the home
 * team's code or label; the away side's when it is the away side's text or
 * label, or (`code`) only its team code. A 1XI v 1XI between two schools can
 * write "1XI" for each side, and the name alone cannot say which then.
 * @param {any} m  @param {unknown} name  @returns {{home: boolean, away: boolean, code: boolean}}
 */
function namedEnds(m, name) {
  if (name == null) return { home: false, away: false, code: false };
  const n = String(name).trim().toLowerCase();
  const eq = (/** @type {unknown} */ x) => x != null && String(x).trim().toLowerCase() === n;
  return { home: eq(m?.homeTeam) || eq(m?.homeLabel), away: eq(m?.awayTeam) || eq(m?.awayLabel), code: eq(m?.awayTeamCode) };
}

/** @param {unknown} s @returns {"home" | "away" | null} */
const otherEnd = (s) => (s === "home" ? "away" : s === "away" ? "home" : null);

/**
 * The end a name names outright: exactly one end by any of its names. Null
 * for a name that names neither end, or both ("1XI" as the home team's code
 * and as the away side's).
 * @param {any} m  @param {unknown} name  @returns {"home" | "away" | null}
 */
function endByName(m, name) {
  const e = namedEnds(m, name);
  const away = e.away || e.code;
  return e.home && !away ? "home" : away && !e.home ? "away" : null;
}

/**
 * The end a name leans to where endByName() cannot say: the home side, for
 * the home team's code that is also the away side's code but not its name.
 * The pad writes the home side's team code and the opponent's name (team1,
 * team2), so that is the home side's innings as the pad writes it; a log
 * that wrote the away side's code instead cannot be told from it by name.
 * @param {any} m  @param {unknown} name  @returns {"home" | null}
 */
function leanByName(m, name) {
  const e = namedEnds(m, name);
  return e.home && e.code && !e.away ? "home" : null;
}

/**
 * Whether a name is one of the fixture's own, for either side. A log whose
 * names are none of the fixture's (an old demonstration, a hand-built log)
 * keeps its own words: nothing here renames it.
 * @param {any} m  @param {unknown} name
 */
function namesFixture(m, name) {
  const e = namedEnds(m, name);
  return e.home || e.away || e.code;
}

/**
 * An innings' side by its names: its batting side's name or key, else the
 * other end from its fielding side's. `lean` (leanByName()) where none names
 * one end outright.
 * @param {any} m  @param {any} inn  @param {boolean} lean
 * @returns {"home" | "away" | null}
 */
function inningsByName(m, inn, lean) {
  const by = (/** @type {(m: any, n: unknown) => "home" | "away" | null} */ f) =>
    f(m, inn?.battingTeam) ?? f(m, inn?.teamKey) ?? otherEnd(f(m, inn?.bowlingTeam) ?? f(m, inn?.bowlingTeamKey));
  return by(endByName) ?? (lean ? by(leanByName) : null);
}

/**
 * Which side of the fixture an innings' batting side is, or a name's. An
 * innings stamped by withSides() says it outright (`fixtureSide`); otherwise
 * its names are compared with the fixture's own names, as written. A name
 * both sides share outright ("1XI" as both sides' names) is neither: null,
 * never the home side by default.
 * @param {any} m  @param {any} x  an innings, or a name  @returns {"home" | "away" | null}
 */
export function sideOfTeam(m, x) {
  if (x != null && typeof x === "object") {
    if (x.fixtureSide === "home" || x.fixtureSide === "away") return x.fixtureSide;
    return inningsByName(m, x, true);
  }
  return endByName(m, x) ?? leanByName(m, x);
}

/**
 * The side that batted first by the toss on the fixture row, or null.
 * @param {any} m  @returns {"home" | "away" | null}
 */
export function battedFirstByToss(m) {
  const won = m?.tossWonBy === "home" || m?.tossWonBy === "away" ? m.tossWonBy : null;
  if (!won || (m?.tossDecision !== "bat" && m?.tossDecision !== "bowl")) return null;
  return m.tossDecision === "bat" ? won : otherEnd(won);
}

/** The squad ids an innings' side carries. @param {any[] | undefined} sq */
const idsOf = (sq) => new Set((sq ?? []).map((p) => (p && typeof p === "object" ? p.id : p)).filter((id) => typeof id === "string" && id));

/**
 * Whether two innings were batted by the same side, from what each carries:
 * the boys in its squads (a boy plays for one side), else two different
 * names. Null when neither says: the same name on both, and no squads.
 * @param {any} a  @param {any} b  @returns {boolean | null}
 */
function sameSide(a, b) {
  const meet = (/** @type {Set<string>} */ x, /** @type {Set<string>} */ y) => [...x].some((id) => y.has(id));
  const aBat = idsOf(a.squad), aBowl = idsOf(a.bowlingSquad), bBat = idsOf(b.squad), bBowl = idsOf(b.bowlingSquad);
  const same = meet(aBat, bBat) || meet(aBowl, bBowl), other = meet(aBat, bBowl) || meet(aBowl, bBat);
  if (same !== other) return same;
  const key = (/** @type {any} */ x) => String(x?.teamKey ?? x?.battingTeam ?? "").trim().toLowerCase();
  return key(a) && key(b) && key(a) !== key(b) ? false : null;
}

/**
 * Which side of the fixture batted each innings, aligned with `innings`
 * (null for a missing innings). By name where the name names one side
 * outright; where it does not (a 1XI v 1XI can write "1XI" for both), by the
 * innings' own side: the boys its squads carry against the first innings'
 * (or two different names), and the order of play from the side that
 * batted first — named outright, else the toss on the fixture, else the
 * name's lean (leanByName()), else the home side. A super over is opened by
 * the side that batted last before it where nothing else says.
 * @param {any} m  @param {any[]} innings  the fold's, by number or compacted
 * @returns {("home" | "away" | null)[]}
 */
export function inningsSides(m, innings = []) {
  const list = innings ?? [];
  /** @type {("home" | "away" | null)[]} */
  const out = list.map((inn) => (inn ? inningsByName(m, inn, false) : null));
  const main = list.map((inn, k) => ({ inn, k })).filter(({ inn }) => inn && inn.superOver == null);
  if (!main.length) return out;
  const f = main[0];
  if (out[f.k] == null) {
    // Anchored on another innings named outright, where the two say how they stand.
    for (const { inn, k } of main) {
      if (out[k] == null || k === f.k) continue;
      const same = sameSide(inn, f.inn);
      if (same != null) { out[f.k] = same ? out[k] : otherEnd(out[k]); break; }
    }
  }
  if (out[f.k] == null) {
    const named = main.findIndex(({ k }) => out[k] != null);
    out[f.k] = battedFirstByToss(m) ?? inningsByName(m, f.inn, true)
      ?? (named >= 0 ? (named % 2 === 0 ? out[main[named].k] : otherEnd(out[main[named].k])) : "home");
  }
  const first = /** @type {"home" | "away"} */ (out[f.k]);
  main.forEach(({ inn, k }, p) => {
    if (out[k] != null) return;
    const same = sameSide(inn, f.inn);
    out[k] = same != null ? (same ? first : otherEnd(first)) : p % 2 === 0 ? first : otherEnd(first);
  });
  // Super overs: each pair opened by the side that batted last before it.
  let last = out[main[main.length - 1].k];
  /** @type {number | null} */ let pair = null;
  /** @type {"home" | "away" | null} */ let opener = null;
  list.forEach((inn, k) => {
    if (!inn || inn.superOver == null) return;
    const opens = inn.superOver !== pair;
    if (opens) pair = inn.superOver;
    if (out[k] == null) {
      const same = sameSide(inn, f.inn);
      out[k] = same != null ? (same ? first : otherEnd(first)) : opens ? last : otherEnd(opener);
    }
    if (opens) opener = out[k];
    last = out[k];
  });
  return out;
}

/**
 * An innings' side by the name of its batting side alone, never by a
 * withSides() stamp: null where it does not name one side outright ("1XI" v
 * "1XI"). `lean`: the home team's code that is only the away side's code too
 * reads as home, as sideOfTeam() reads it. For a screen that would rather
 * say nothing than guess (the coach's and the captain's "ours",
 * lib/cockpit.js and lib/captain.js), which reads its own players' ids
 * before it leans.
 * @param {any} m  @param {any} inn  @param {boolean} [lean]  @returns {"home" | "away" | null}
 */
export const sideOfTeamByName = (m, inn, lean = false) =>
  endByName(m, inn?.battingTeam) ?? (lean ? leanByName(m, inn?.battingTeam) : null);

/**
 * The fold's innings, each stamped with the side of the fixture that batted
 * it (`fixtureSide`, inningsSides()), so that every screen naming an
 * innings' side — the scorecard's headers, the innings break, the board, the
 * result — names the side that batted it, even when both sides share a
 * name. Stamped in place, as the fold's own objects, and returned.
 * @template T  @param {any} m  @param {T[]} innings  @returns {T[]}
 */
export function withSides(m, innings) {
  if (!Array.isArray(innings)) return innings;
  const sides = inningsSides(m, innings);
  innings.forEach((inn, k) => {
    if (!inn || typeof inn !== "object") return;
    const x = /** @type {any} */ (inn);
    // Only an innings that names the fixture's own sides: one whose names are
    // none of them keeps its own words (teamOf() names it as written).
    const ours = [x.battingTeam, x.teamKey, x.bowlingTeam, x.bowlingTeamKey].some((n) => namesFixture(m, n));
    x.fixtureSide = ours ? sides[k] : undefined;
  });
  return innings;
}

/**
 * A side as the Match Centre names it: the batting side of an innings (an
 * innings object; stamped by withSides() wherever both sides may share a
 * name), or the side a name names.
 * @param {any} m  @param {any} x  an innings, or a name
 * @returns {{full: string, short: string}}
 */
export function teamOf(m, x) {
  const s = sideOfTeam(m, x);
  if (s) return sidesOf(m)[s];
  const name = x != null && typeof x === "object" ? x.battingTeam ?? x.teamKey : x;
  const full = String(name ?? "").trim() || "—";
  return { full, short: sideName({ fallback: full }).short };
}

/**
 * The fielding side of an innings, as teamOf() names a side.
 * @param {any} m  @param {any} inn
 * @returns {{full: string, short: string}}
 */
export function fieldingTeamOf(m, inn) {
  const s = otherEnd(sideOfTeam(m, inn));
  if (s) return sidesOf(m)[s];
  const full = String(inn?.bowlingTeam ?? inn?.bowlingTeamKey ?? "").trim() || "—";
  return { full, short: sideName({ fallback: full }).short };
}

/**
 * The commentary's `teamName` (deriveCommentary(), lib/superOver.js
 * superOverCommentary()) for a fixture: the side a name names, as the Match
 * Centre names it; where both sides share the name ("1XI" v "1XI"), the side
 * the generator says it means — the batting or fielding side of an innings
 * (inningsSides()), or the side that won (winnerSideOf()).
 * @param {any} match  @param {any[] | null | undefined} innings  the fold's, by number
 * @param {any} [result]  the fold's result
 * @returns {(key: unknown, name: unknown, at?: {innings: number, role: string}) => string}
 */
export function teamNamer(match, innings, result = null) {
  const sides = sidesOf(match);
  const list = innings ?? [];
  const by = inningsSides(match, list);
  return (key, name, at) => {
    const named = endByName(match, name) ?? endByName(match, key);
    if (named) return sides[named].full;
    // Only a name the fixture's two sides share is told apart by where it stands; any other is said as written.
    if (at && Number.isInteger(at.innings) && (namesFixture(match, name) || namesFixture(match, key))) {
      const s = at.role === "winner" ? winnerSideOf(match, list, result)
        : at.role === "fielding" ? otherEnd(by[at.innings]) : by[at.innings] ?? null;
      if (s) return sides[s].full;
    }
    return teamOf(match, name ?? key).full;
  };
}

/**
 * The side that won, where the result has a winner: the result's own
 * `winnerSide` (match_result()'s, or a fold told the sides), else the side
 * its winner's name names, else — a name both sides share — the engine's own
 * rule (describeResult()) run again over the innings keyed by the side each
 * was batted by (withSides()). Null when none of these can say.
 * @param {any} m  @param {any[] | null | undefined} innings  @param {any} result
 * @returns {"home" | "away" | null}
 */
export function winnerSideOf(m, innings, result) {
  if (!result) return null;
  if (result.winnerSide === "home" || result.winnerSide === "away") return result.winnerSide;
  if (result.winner == null && result.winnerKey == null) return null;
  const named = endByName(m, result.winner) ?? endByName(m, result.winnerKey);
  if (named) return named;
  const list = (innings ?? []).filter(Boolean);
  if (!list.length) return null;
  const sides = inningsSides(m, list);
  if (sides.some((s) => s == null)) return null;
  const keyed = list.map((inn, k) => ({ ...inn, battingTeam: sides[k], teamKey: sides[k], bowlingTeam: otherEnd(sides[k]), bowlingTeamKey: otherEnd(sides[k]) }));
  const again = describeResult(keyed, { conditions: list[0]?.conditions ?? null, sides: { home: "home", away: "away" } });
  return again?.winnerSide === "home" || again?.winnerSide === "away" ? again.winnerSide : null;
}

// ── The match line ──

/**
 * Where the match is, in words: "1st innings", "Innings break", "2nd
 * innings", "Result".
 * @param {any[]} innings  the fold's, in order  @param {any} [result]  deriveMatch's
 */
export function inningsPhase(innings = [], result = null) {
  const played = innings.filter(Boolean);
  // A super over in play (SCRBRD-114 phase 3b): "Super over 1", not the
  // tie's "Result" — the match is level and not yet decided.
  const so = played.length ? played[played.length - 1].superOver : null;
  if (so != null) return superOverInPlay(played) ? superOverTitle(so) : "Result";
  if (result) return "Result";
  if (!played.length) return "Not started";
  const last = played[played.length - 1];
  if (played.length === 1) return last.complete ? "Innings break" : "1st innings";
  if (played.length === 2 && !last.complete && !(last.ballLog?.length)) return "Innings break";
  return played.length === 2 ? (last.complete ? "Result" : "2nd innings") : `Innings ${played.length}`;
}

/**
 * Which innings the board shows: the one in play — or, at the innings break,
 * the one just finished.
 * @param {any[]} innings  @param {any} [result]
 * @returns {{index: number, atBreak: boolean}}
 */
export function boardInnings(innings = [], result = null) {
  const atBreak = inningsPhase(innings, result) === "Innings break";
  return { index: atBreak ? 0 : Math.max(0, innings.length - 1), atBreak };
}

/**
 * An innings' boundaries, the Analytics tab's figure: its fours and sixes to
 * the rope, as the engine judges each (boundaryHit(), the Laws audit F7) — an
 * all-run four, or runs with overthrows, is none. @param {any} inn
 */
export const boundaryCount = (inn) => (inn?.ballLog ?? []).filter((b) => boundaryHit(b) != null).length;

/** The age group of a side: "U16", or "1st XI" for an open side. @param {string | null | undefined} team */
export function ageGroupOf(team) {
  const t = parseTeam(team);
  if (!t) return null;
  return t.kind === "age" ? `U${t.age}` : teamLabel(team);
}

/**
 * The competition a fixture is played under, by id, or null for a friendly. A live fixture carries it as
 * `competitionId` (lib/live.js asMatch, whose `competition` is always null); the demonstration's as `competition`.
 * Read by `competition` alone, every live league fixture was a friendly to the match page: no competition named,
 * and its result said to wait on the home school's director of sport, not the organiser (PR #492).
 * @param {any} match
 * @returns {string | null}
 */
export function competitionOf(match) {
  return match?.competitionId ?? match?.competition ?? null;
}

/**
 * The line under the board (§10 item 5): competition · age group · ground ·
 * start · weather. One line of body text; a part the fixture does not have
 * is left out, never shown as a dash. Where the match stands is the status
 * sentence's (statusSentence, CRI-1.2), not this line's.
 * @param {{match: any, competition?: string | null, weather?: any}} o
 * @returns {string}
 */
export function matchLine({ match, competition = null, weather = null }) {
  const team = match?.homeLabel ? match?.homeTeam : null;
  const parts = [
    competition,
    ageGroupOf(team ?? match?.homeTeam) ?? null,
    match?.venue ?? null,
    match?.date ? humanDateTime(match.date, match.time ?? null) : null,
    weather ? [weather.tempC != null ? `${weather.tempC}°` : null, weather.condition ? String(weather.condition).toLowerCase() : null].filter(Boolean).join(" ") || null : null,
  ];
  return parts.filter((p) => p != null && String(p).trim() !== "").join(" · ");
}

// ── Names, for the commentary generator ──

/**
 * A reader's `nameOf` for deriveCommentary: the names the log itself carries
 * (the squads on innings_start, which is what the scorecard shows), then the
 * players this reader's own roster read returned, then a name the scorer
 * typed for someone SCRBRD holds no row for. An id nobody names is null, and
 * the generator says the role instead — never the id.
 * @param {any[]} innings  the fold's  @param {{id: string, name?: string | null}[]} [players]
 * @returns {(ref: string) => string | null}
 */
export function nameBook(innings = [], players = []) {
  /** @type {Map<string, string>} */
  const names = new Map();
  for (const inn of innings) {
    if (!inn) continue;
    for (const p of [...(inn.squad ?? []), ...(inn.bowlingSquad ?? [])]) {
      const id = p?.id ?? p;
      if (typeof id === "string" && p?.name) names.set(id, p.name);
    }
  }
  const roster = new Map(players.filter((p) => p?.id && p?.name).map((p) => [p.id, /** @type {string} */ (p.name)]));
  return (ref) => names.get(ref) ?? roster.get(ref) ?? (UUID.test(ref) ? null : ref);
}

/**
 * Whether a name is no name: missing, or an id where the name should be (the
 * fold names a boy by his id when the squads it was given carry no name for
 * him). A name the scorer typed is a name, even where it is also his reference.
 * @param {unknown} name
 */
export const isUnnamed = (name) => name == null || String(name).trim() === "" || UUID.test(String(name).trim());

/**
 * A name fit to print where a name goes: the name, or `word` where it is no
 * name (isUnnamed()). The last guard on a card; namedInnings() has already
 * named everyone it can by then.
 * @param {unknown} name  @param {string} word
 */
export const shownName = (name, word) => (isUnnamed(name) ? word : String(name));

/**
 * The fold's innings with every boy named as the scorecard names him for this
 * reader: a batter, bowler or keeper the fold could only name by his id is
 * given the name nameBook() has for him — the names the log's squads carry in
 * any innings, the players this reader's own roster read returned, a name the
 * scorer typed — else his place ("Batter 4", "Bowler 2", "Keeper"), as the
 * public page names a boy it may not name (publicLog.js unnamedToPositions()).
 * Never an id. The names in the partnerships, the fall of wickets and the
 * dismissals follow. Nothing is read that the reader does not already read.
 * Renamed in place, as the fold's own objects (MatchView folds afresh when
 * the roster arrives), and returned.
 * @template T  @param {T[]} innings  the fold's  @param {{id: string, name?: string | null}[]} [players]  the reader's roster read
 * @returns {T[]}
 */
export function namedInnings(innings, players = []) {
  if (!Array.isArray(innings)) return innings;
  const book = nameBook(innings, players);
  /** @type {Map<string, string>} id → the name printed for him, across the match */
  const said = new Map();
  /** @param {any} x  @param {string} word */
  const name = (x, word) => {
    if (!x || !isUnnamed(x.name)) return;
    const known = typeof x.id === "string" ? book(x.id) : null;
    x.name = known && !isUnnamed(known) ? known : word;
    if (typeof x.id === "string") said.set(x.id, x.name);
  };
  for (const inn of /** @type {any[]} */ (innings)) {
    if (!inn) continue;
    (inn.batsmen ?? []).forEach((/** @type {any} */ b, /** @type {number} */ k) => name(b, `Batter ${k + 1}`));
    (inn.bowlers ?? []).forEach((/** @type {any} */ b, /** @type {number} */ k) => name(b, `Bowler ${k + 1}`));
    for (const k of inn.keepers ?? []) name(k, "Keeper");
  }
  /** @param {unknown} text  @param {string} word */
  const fix = (text, word) => (typeof text !== "string" ? text : text.trim() === "" ? text
    : said.get(text) ?? (UUID.test(text.trim()) ? shownName(book(text.trim()), word) : text));
  const ANY_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  for (const inn of /** @type {any[]} */ (innings)) {
    if (!inn) continue;
    for (const p of inn.partnerships ?? []) { p.bat1 = fix(p.bat1, "Batter"); p.bat2 = fix(p.bat2, "Batter"); }
    for (const f of inn.fow ?? []) f.batsman = fix(f.batsman, "Batter");
    for (const b of inn.batsmen ?? []) {
      if (typeof b.dismissal === "string") b.dismissal = b.dismissal.replace(ANY_UUID, (id) => said.get(id) ?? shownName(book(id), "a fielder"));
    }
  }
  return innings;
}

// ── The scorecard ──

/** Overs as a card writes them: "17.5", or "20" for a whole number. @param {number} balls */
export const oversOf = (balls) => (balls % 6 === 0 ? String(balls / 6) : `${Math.floor(balls / 6)}.${balls % 6}`);

/**
 * The fall of wickets as the prototype writes it: "43/3 · R Rickelton · 5.5".
 * @param {any} inn  @returns {string[]}
 */
export function fowLines(inn) {
  return (inn?.fow ?? []).map((f) => `${f.runs}/${f.wickets} · ${f.batsman} · ${f.overs}`);
}

/**
 * The squad members who did not bat, in squad order: everyone on the
 * innings' squad the fold has no batting line for.
 * @param {any} inn  @returns {{id: string, name: string}[]}
 */
export function didNotBat(inn) {
  const batted = new Set((inn?.batsmen ?? []).map((b) => b.id));
  return (inn?.squad ?? [])
    .map((p) => ({ id: p?.id ?? p, name: p?.name ?? null }))
    .filter((p) => p.id != null && p.name && !batted.has(p.id) && p.id !== inn?.twelfthMan);
}

/**
 * Who kept wicket for the side batting in innings `i` (SCRBRD-126): every
 * keeper of an innings that side fielded in, by reference. The scorecard
 * marks each † beside his name, as a printed card does. Empty when no
 * keeper was recorded — every match before SCRBRD-126, and a public page,
 * whose log does not carry the keeper.
 * @param {any[]} innings  the match's folded innings
 * @param {number} i
 * @returns {Set<string>}
 */
export function keepersOfSide(innings, i) {
  const inn = innings?.[i];
  /** @type {Set<string>} */ const out = new Set();
  if (!inn) return out;
  const side = inn.teamKey ?? inn.battingTeam;
  // By the side each innings was batted by where withSides() stamped it: two
  // sides that share a name ("1XI" v "1XI") are not one side.
  const stamped = (/** @type {any} */ x) => x?.fixtureSide === "home" || x?.fixtureSide === "away";
  for (const x of innings) {
    if (!x) continue;
    const fielded = stamped(inn) && stamped(x) ? x.fixtureSide !== inn.fixtureSide : side != null && (x.bowlingTeamKey ?? x.bowlingTeam) === side;
    if (fielded) for (const k of x.keepers ?? []) out.add(k.id);
  }
  return out;
}

/**
 * Extras broken out as the card has them: NB · WD · B · LB · PEN.
 * @param {any} inn
 */
export function extrasOf(inn) {
  const e = inn?.extras ?? {};
  // An innings from a paper scorebook (SCRBRD-120) records only the kinds the
  // book gave: the rest are null and stay null, never nought (D12).
  const none = inn?.summarised ? null : 0;
  const parts = { NB: e.noBall ?? none, WD: e.wide ?? none, B: e.bye ?? none, LB: e.legBye ?? none, PEN: e.penalty ?? none };
  const given = Object.values(parts).filter((v) => v !== null);
  return { total: given.length ? given.reduce((a, b) => a + b, 0) : (inn?.summarised ? null : 0), parts };
}

/**
 * A batter's scoring strokes, counted off the fold's own log: how many 1s,
 * 2s, 3s, 4s and 6s he took, off the bat.
 * @param {any} inn  @param {string} id
 */
export function runCounts(inn, id) {
  /** @type {Record<"1"|"2"|"3"|"4"|"6", number>} */
  const out = { 1: 0, 2: 0, 3: 0, 4: 0, 6: 0 };
  for (const b of inn?.ballLog ?? []) {
    if ((b.strikerId ?? b.striker) !== id) continue;
    const r = runsOffBat(b);
    if (r === 1 || r === 2 || r === 3 || r === 4 || r === 6) out[/** @type {"1"} */ (String(r))] += 1;
  }
  return out;
}

/**
 * The key of the commentary line that tells a batter's dismissal: the
 * delivery (or the retirement) that got him out, as deriveCommentary keys it.
 * @param {any} inn  @param {string} id  @param {any[]} [events]  the innings' log, for a wicket with no delivery
 * @returns {string | null}
 */
export function dismissalKey(inn, id, events = []) {
  const ball = (inn?.ballLog ?? []).find((b) => isWicketBall(b) && !b.freeHitSaved && (b.dismissed ?? b.strikerId) === id);
  if (ball?.id) return `e:${ball.id}`;
  const retired = events.filter((e) => e.kind === "retire" && e.type === "W" && e.batter === id).pop();
  return retired?.id ? `e:${retired.id}` : null;
}

// ── The innings break (§10 item 10) ──

/**
 * What the break says about the innings just played: its top scorers, its
 * best bowling, who hit the most boundaries, and the best strike rate (ten
 * balls or more, so a single ball does not top it).
 * @param {any} inn
 */
export function inningsBreak(inn) {
  const bats = [...(inn?.batsmen ?? [])];
  const topScorers = bats.filter((b) => b.balls > 0 || b.runs > 0)
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, 3);
  const bestBowling = [...(inn?.bowlers ?? [])].filter((b) => b.balls > 0)
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 2);
  const boundaries = bats.map((b) => ({ ...b, hits: b.fours + b.sixes })).filter((b) => b.hits > 0)
    .sort((a, b) => b.hits - a.hits || b.sixes - a.sixes)[0] ?? null;
  const strikeRate = bats.filter((b) => b.balls >= 10)
    .map((b) => ({ ...b, sr: (b.runs / b.balls) * 100 }))
    .sort((a, b) => b.sr - a.sr)[0] ?? null;
  return { topScorers, bestBowling, boundaries, strikeRate };
}

// ── The result, in one clear moment (SCRBRD-100 item 3) ──

/**
 * The result, in the words the fold already gives ("Team X won by 23 runs",
 * "Team X won by 4 wickets", "Match tied"). Never a second guess at a winner
 * or a margin — `deriveMatch()`'s `result` is the only source, exactly as
 * `MatchView` and the post-match report already compose it.
 * SCRBRD-114 phase 3a: a result with an `outcome` — the fold's (describeResult())
 * or match_result()'s row (resultFromRow()) — is put in words by
 * resultWords(), the one rule for both: "No result", "Match drawn",
 * "Walkover to …", an organiser's award beside play's result. Each side is
 * named as the Match Centre names it, by home or away where the result
 * says which, else by the innings' own name. `reasons: false` for the public
 * page, which never shows an organiser's free text. `innings`: the fold's,
 * where the screen has them, so a winner both sides share a name with
 * ("1XI" v "1XI") is named by the side that won (winnerSideOf()).
 * @param {any} match  @param {any} result
 * @param {{reasons?: boolean, innings?: any[] | null}} [o]
 * @returns {string | null}
 */
export function resultText(match, result, { reasons = true, innings = null } = {}) {
  if (!result) return null;
  const sides = sidesOf(match);
  /** @param {unknown} key */
  const named = (key) => {
    const s = endByName(match, key)
      ?? (namesFixture(match, key) && (key === result.winner || key === result.winnerKey) ? winnerSideOf(match, innings, result) : null);
    return s ? sides[s].full : teamOf(match, key).full;
  };
  if (result.outcome) {
    return resultWords(result, {
      reasons,
      nameOf: (key, side) => (side === "home" || side === "away" ? sides[side].full : named(key)),
    });
  }
  if (result.winner == null) return result.margin && result.margin !== "tie" ? `Match tied (${result.margin})` : "Match tied";
  return `${named(result.winner)} won by ${result.margin}`;
}

// ── CRI-1.2: the match's state, in one sentence ──

/**
 * The toss, in words: "Hilton College 1XI won the toss and chose to bat".
 * Null when the fixture read carries no toss. @param {any} match
 */
export function tossWords(match) {
  if (!match?.tossWonBy || !match?.tossDecision) return null;
  const side = sidesOf(match)[match.tossWonBy === "home" ? "home" : "away"];
  return `${side.full} won the toss and chose to ${match.tossDecision === "bowl" ? "bowl" : "bat"}`;
}

/**
 * The second innings' target, as the fold has it — the umpires' (or the
 * pad's) where one was written, else one more than the first innings — and
 * none in a match of two innings a side, whose chase is the fourth
 * (lib/superOver.js chaseOf(), the Laws audit F2). The one copy: the
 * Summary's board and break card (tabs-core.jsx) and the status sentence.
 * @param {any[]} innings  the match's own innings, in order
 * @returns {number | null}
 */
export const targetOf = (innings) => matchChaseOf(innings, 1)?.target ?? null;

/**
 * Two innings a side: the fold's frozen conditions on its innings
 * (superOver.js twoInningsPlayed()), or the fold context's where a screen
 * passes them. @param {any[]} played @param {any} conditions
 */
const twoInningsOf = (played, conditions) => twoInningsPlayed(played) || conditions?.["format.innings_per_side"] === 2;

/** @param {number} n  @param {string} one  @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The states a fixture is in, each of which statusSentence() says one way:
 *
 *   upcoming       "Starts at 14:00" (or "Not started" with no time)
 *   toss           "Hilton College 1XI won the toss and chose to bat"
 *   live           "In play": live, and nothing more is known (the list's read has no log)
 *   first_innings  the toss's words, or "Hilton College 1XI batting first"
 *   stopped        "Play stopped · " and where it stands ("Play stopped · Westville … need 45 runs off 34 balls")
 *   innings_break  "Innings break: Westville Boys' High 1XI need 145 to win from 20 overs"
 *   chase          "Westville Boys' High 1XI need 45 runs off 34 balls" ("… need 45 runs to win" with no over limit)
 *   lead           two innings a side, innings 2 or 3: "Westville Boys' High 1XI trail by 20 runs" ("lead by", "Scores level")
 *   super_over     "Match tied; super over 1 in progress" (lib/superOver.js)
 *   result         the result's own words (resultText, or the server's)
 *   abandoned      "Match abandoned"
 *   complete       "Match over": finished, and no result to word
 *   postponed      "Postponed": called off before play, to be replayed on a new date (db/133)
 */
export const STATUS_STATE = Object.freeze(["upcoming", "toss", "live", "first_innings", "stopped", "innings_break", "chase", "lead",
  "super_over", "result", "abandoned", "complete", "postponed"]);

/**
 * Has play started under a match page that holds the fixture as still to be
 * played? The page's fixture is the Match Centre list's row, read when Matches
 * opened; the first ball makes the fixture live on the server (db/165), and
 * only the page's own log poll sees it. True when the log on screen has a ball
 * and the row still says "upcoming": the page then asks for the fixture again
 * (the match-day bug of 16 Dec 2026: no live refresh, no Provisional, no
 * Confirm the result, until the coach left Matches). Pure.
 * @param {any} match  @param {any[]} innings  the log's innings (deriveMatch())  @param {{demo?: boolean}} [o]
 */
export function playStartedUnder(match, innings, { demo = false } = {}) {
  if (demo || match?.status !== "upcoming") return false;
  return (innings ?? []).some((i) => (i?.ballLog?.length ?? 0) > 0 || (i?.balls ?? 0) > 0);
}

/**
 * Is the check book asked about on this match page (SECOND_SCORER, db/183)?
 * Before play and during it, never for a demonstration, and never once the
 * result is the coach's to confirm. Pure. @param {any} match
 * @param {{provisional: boolean, demo?: boolean}} o
 */
export const checkBookAsked = (match, { provisional, demo = false }) =>
  !demo && (match?.status === "live" || match?.status === "upcoming") && !provisional;

/**
 * Does the page offer "Keep the check book" (or "Open the check book")? Only
 * while it is asked (checkBookAsked()): an answer read before play is not an
 * offer once the result is to confirm (the match-day bug of 16 Dec 2026), and
 * never to the pen's own scorer. Pure.
 * @param {boolean} asked  @param {{may?: any, party?: string} | null | undefined} answer  check_book_may's
 */
export const offersCheckBook = (asked, answer) => !!asked && !!answer?.may && answer.party !== "pen";

/**
 * Where a fixture stands, in one sentence: what the Match Centre's list
 * card and the match's header both say, so the two cannot differ (CRI-1.2,
 * Cricinfo plan G3). Every figure is the fold's; a thing the fold does not
 * have is not said. The list's read has no log, so a list card passes no
 * fold and gets the fixture's own facts (its start, its toss, its result);
 * the header passes the fold and gets the innings too.
 *
 * `match.status` is the product's vocabulary (lib/live.js asMatch: a
 * database 'scheduled' is "upcoming", 'abandoned' is "complete" with
 * `calledOff`; the public page keeps "abandoned").
 *
 * @param {any} match  a fixture row (lib/live.js asMatch, publicLog.js asPublicMatch, or a demo one)
 * @param {{innings?: any[], result?: any, conditions?: any} | null} [fold]  deriveMatch()'s, where the screen
 *   has the log, with the fold's `conditions` (two innings a side, `format.innings_per_side`, is read from them)
 * @param {{result?: string | null}} [o]  `result`: the screen's own words for a decided match (the
 *   server's, SCRBRD-114 phase 3a), which stand before the fold's
 * @returns {{state: string, text: string}}
 */
export function statusSentence(match, fold = null, { result = null } = {}) {
  // Each innings by the side that batted it, even where both share a name ("1XI" v "1XI").
  const innings = withSides(match, (fold?.innings ?? []).filter(Boolean));
  const status = match?.status;
  // Postponed (db/133): no result and no figures, whatever else is on record.
  if (status === "postponed") return { state: "postponed", text: "Postponed" };
  // A super over being played: the match is level, not yet decided.
  const so = liveSuperOverLine(innings, status);
  if (so) return { state: "super_over", text: so };
  const words = result ?? resultText(match, fold?.result ?? null, { innings })
    ?? (status !== "live" && typeof match?.result === "string" ? match.result : null);
  if (match?.calledOff || status === "abandoned") return words ? { state: "result", text: words } : { state: "abandoned", text: "Match abandoned" };
  if (words) return { state: "result", text: words };
  if (status === "complete") return { state: "complete", text: "Match over" };
  const toss = tossWords(match);
  const played = innings.filter((i) => i.superOver == null);
  if (played.length) {
    const now = (twoInningsOf(played, fold?.conditions) ? twoInnings : inPlay)(match, played, fold?.result ?? null, toss);
    // Play stopped: said first, then where the match stands. The banner
    // under the header (RevisionBanner) says why and when, so this does not.
    return played[played.length - 1].stopped ? { state: "stopped", text: `Play stopped · ${now.text}` } : now;
  }
  if (toss) return { state: "toss", text: toss };
  if (status === "live") return { state: "live", text: typeof match?.result === "string" && match.result ? match.result : "In play" };
  return { state: "upcoming", text: match?.time ? `Starts at ${match.time}` : "Not started" };
}

/**
 * statusSentence() for a match with an innings on the log and no result.
 * @param {any} match  @param {any[]} played  the match's own innings  @param {any} result  @param {string | null} toss
 * @returns {{state: string, text: string}}
 */
function inPlay(match, played, result, toss) {
  const inn = played[played.length - 1];
  const first = played[0];
  // No over limit (a declaration match): no balls to count, no overs to name.
  // The fold gives every innings 20 overs by default, so its figure is not asked then.
  const timed = formatKind(match?.format) === "declaration" || !Number.isInteger(inn.overs ?? match?.overs);
  if (inningsPhase(played, result) === "Innings break") {
    const target = targetOf(played) ?? first.runs + 1;
    const overs = timed ? null : played[1]?.overs ?? first.overs ?? match?.overs;
    const chasing = fieldingTeamOf(match, first).full;
    return { state: "innings_break", text: `Innings break: ${chasing} need ${target} to win${overs ? ` from ${overs} overs` : ""}` };
  }
  // One innings a side: the side batting second is chasing.
  if (played.length === 2) {
    const target = targetOf(played) ?? first.runs + 1;
    const side = teamOf(match, inn).full;
    const need = Math.max(0, target - inn.runs);
    const left = timed ? null : Math.max(0, (inn.overs ?? match.overs) * 6 - inn.balls);
    return { state: "chase", text: `${side} need ${count(need, "run", "runs")}${left != null ? ` off ${count(left, "ball", "balls")}` : " to win"}` };
  }
  if (played.length === 1) {
    return { state: "first_innings", text: toss ?? `${teamOf(match, inn).full} batting first` };
  }
  return { state: "first_innings", text: `${teamOf(match, inn).full} batting, innings ${played.length}` };
}

/**
 * statusSentence() for two innings a side (format.innings_per_side = 2): the
 * second innings is not a chase — a side passing the other's first innings
 * has won nothing yet (replay.mjs describeResult, D11). Innings 2 and 3 say
 * the lead ("trail by 20 runs"), as a two-day scorer would; the fourth is the
 * chase, whose target is the fold's where it has one, else the runs it needs
 * to pass the other side's two. No balls are counted: the time is the limit.
 * Between innings, the lead of the side that has just batted.
 * @param {any} match  @param {any[]} played  @param {any} _result  @param {string | null} toss
 * @returns {{state: string, text: string}}
 */
function twoInnings(match, played, _result, toss) {
  const inn = played[played.length - 1];
  // The side that batted it (withSides()), else its name.
  const keyOf = (/** @type {any} */ x) => x?.fixtureSide ?? String(x?.teamKey ?? x?.battingTeam ?? "").trim().toLowerCase();
  const runsFor = (/** @type {any} */ x, /** @type {boolean} */ same) => played.filter((y) => (keyOf(y) === keyOf(x)) === same).reduce((n, y) => n + (y.runs ?? 0), 0);
  const side = teamOf(match, inn).full;
  const lead = () => {
    const d = runsFor(inn, true) - runsFor(inn, false);
    return d === 0 ? "Scores level" : `${side} ${d > 0 ? "lead" : "trail"} by ${count(Math.abs(d), "run", "runs")}`;
  };
  const between = inn.complete && played.length < 4;
  if (between) return { state: "innings_break", text: `Innings break: ${lead()}` };
  if (played.length === 1) return { state: "first_innings", text: toss ?? `${side} batting first` };
  if (played.length < 4) return { state: "lead", text: lead() };
  // The fourth innings' target: chaseOf()'s (the fold's, else the runs it trails by over the three before it, plus one).
  const target = matchChaseOf(played, 3)?.target ?? inn.target ?? (runsFor(inn, false) - (runsFor(inn, true) - inn.runs) + 1);
  return { state: "chase", text: `${side} need ${count(Math.max(0, target - inn.runs), "run", "runs")} to win` };
}

// ── A rain delay or interruption (SCRBRD-100 item 1) ──

/**
 * The umpires' own words for a revision's reason (mirrors the closed list on
 * the pad's RevisionSheet, `scorer/sheets.jsx`, and the label
 * `commentary.mjs`'s REVISION_REASON_WORDS carries for the same reasons — that
 * map is private to the generator, so this is its own copy of the same short
 * vocabulary, for a banner rather than a sentence).
 * @type {Readonly<Record<string, string>>}
 */
const REVISION_LABEL = Object.freeze({
  rain: "Rain delay", bad_light: "Bad light", "bad light": "Bad light",
  late_start: "Late start", "late start": "Late start",
  ground_unfit: "Ground unfit", "ground unfit": "Ground unfit",
});

/**
 * A clear status for an interrupted innings — the one signal the log
 * actually carries. There is no "play is stopped right now" event: only a
 * `revision` the umpires recorded, after the fact, cutting the overs and/or
 * resetting the target (`inn.revised`, replay.mjs). This reads honestly as
 * "the innings WAS revised", not "play is paused and will resume at…", which
 * nothing in the log says.
 * @param {any} inn  the fold's, or null
 * @returns {{label: string, text: string} | null}
 */
export function revisionNotice(inn) {
  // ── SCRBRD-130 R1: play stopped now, and the umpires' par, from the fold ──
  if (inn?.stopped) {
    const s = inn.stopped;
    const why = { rain: "Rain", bad_light: "Bad light", wet_ground: "A wet ground" }[s.reason] ?? "Play stopped";
    return { label: "Play stopped", text: `${why === "Play stopped" ? "Play stopped" : `${why} stopped play`} at ${Math.floor(s.balls / 6)}.${s.balls % 6} ov, ${s.runs}/${s.wickets}` };
  }
  const r = inn?.revised;
  if (r && r.overs == null && r.target == null && r.par != null) {
    return { label: REVISION_LABEL[String(r.reason ?? "").toLowerCase()] ?? "Play interrupted", text: `Par score announced: ${r.par}` };
  }
  // ── end SCRBRD-130 R1 ──
  if (!r || (r.overs == null && r.target == null)) return null;
  const text = r.overs != null && r.target != null ? `Overs revised to ${r.overs}; target ${r.target}`
    : r.overs != null ? `Overs revised to ${r.overs}`
      : `Target revised to ${r.target}`;
  return { label: REVISION_LABEL[String(r.reason ?? "").toLowerCase()] ?? "Play interrupted", text };
}

// ── No live matches (SCRBRD-100 item 1) ──

/**
 * The next few upcoming fixtures and the last few results, from the list's
 * own read — never a second fetch. Sorted properly rather than trusting the
 * read's own order, which is newest-first across every status.
 * @param {any[]} matches  @param {{limit?: number}} [o]
 */
export function upcomingAndRecent(matches = [], { limit = 3 } = {}) {
  const key = (m) => `${m.date ?? ""}T${m.time ?? "00:00"}`;
  const upcoming = matches.filter((m) => m.status === "upcoming" && m.date)
    .sort((a, b) => key(a).localeCompare(key(b))).slice(0, limit);
  const recent = matches.filter((m) => m.status === "complete" && m.date)
    .sort((a, b) => key(b).localeCompare(key(a))).slice(0, limit);
  return { upcoming, recent };
}

/**
 * The Matches list in sections, so it answers "what's on, and how is it
 * going" without reading every row (the list rework, 16 Dec 2026):
 *
 *   live      in play now, the first to start first
 *   today     still to be played, on today's SA day (never a postponed one)
 *   unplayed  still marked to be played, and its SA day has passed: it is not
 *             coming up, and nobody has said what happened (Kameel, 17 Dec
 *             2026: a fixture eight days gone sat under Coming up). Latest
 *             first. UNPLAYED_NOTE says what is needed and whose it is
 *   coming    still to be played after today, soonest first; a postponed
 *             fixture is always here, whatever its old day says; one with no
 *             day yet goes last
 *   results   played, called off or abandoned: the latest first
 *
 * A section with nothing in it is left out. Ties keep the read's order. The
 * filter chips narrow `matches` before this; it only groups and orders.
 * Pure: `today` is the SA day ("YYYY-MM-DD", lib/saTime.js saDate), never UTC's.
 * @param {any[]} matches  @param {string | null} [today]
 * @returns {{key: "live" | "today" | "unplayed" | "coming" | "results", label: string, rows: any[]}[]}
 */
export function listSections(matches = [], today = null) {
  const key = (/** @type {any} */ m) => `${m.date ?? ""}T${m.time ?? "00:00"}`;
  const toPlay = (/** @type {any} */ m) => m.status === "upcoming" || m.status === "postponed";
  // A postponed fixture is not on today, whatever day it was first set for: it waits for a new one.
  const isToday = (/** @type {any} */ m) => !!today && m.date === today && m.status !== "postponed";
  // Its day gone by, still marked to be played, and not postponed (a postponed one waits for its new day).
  const gone = (/** @type {any} */ m) => !!today && !!m.date && m.date < today && m.status === "upcoming";
  /** @type {Record<string, {m: any, i: number}[]>} */
  const by = { live: [], today: [], unplayed: [], coming: [], results: [] };
  matches.forEach((m, i) => {
    const at = m.status === "live" ? "live"
      : toPlay(m) && !m.calledOff ? (isToday(m) ? "today" : gone(m) ? "unplayed" : "coming")
      : "results";
    by[at].push({ m, i });
  });
  // Soonest first, and a fixture with no day yet after every dated one (it is not the soonest, it is unknown).
  const soonest = (/** @type {{m: any, i: number}} */ a, /** @type {{m: any, i: number}} */ b) =>
    (a.m.date ? 0 : 1) - (b.m.date ? 0 : 1) || key(a.m).localeCompare(key(b.m)) || a.i - b.i;
  const latest = (/** @type {{m: any, i: number}} */ a, /** @type {{m: any, i: number}} */ b) => key(b.m).localeCompare(key(a.m)) || a.i - b.i;
  /** @type {[("live" | "today" | "unplayed" | "coming" | "results"), string, typeof soonest][]} */
  const order = [["live", "Live", soonest], ["today", "Today", soonest], ["unplayed", "Needs an outcome", latest],
                 ["coming", "Coming up", soonest], ["results", "Results", latest]];
  return order.map(([k, label, sort]) => ({ key: k, label, rows: by[k].sort(sort).map((x) => x.m) })).filter((s) => s.rows.length > 0);
}

/**
 * Under "Needs an outcome": what is needed, and whose it is. A new date or a call-off is the school office's
 * (fixture.update, as lib/scorerHome.js OWNER says it); a match played on paper comes in through the scorebook.
 */
export const UNPLAYED_NOTE = "Its day has passed and nothing was scored on SCRBRD. The school office records what happened: a new date, called off, or the paper scorebook.";

// ── The full-time screen links onward (SCRBRD-100 item 4) ──

/**
 * A side's own next fixture, from the SAME list read the Match Centre already
 * has — never a second one. Matched on its own home label
 * (`fixture_side_label()`'s output, which is the same string for the same
 * school and team every time), because the list read never carries the away
 * side's school id: only a side that is itself a SCRBRD tenant (whose label
 * therefore ever appears as somebody's HOME side) can be found this way. An
 * opponent typed in free text — not a tenant — has no fixture to find, and
 * this honestly returns null for one rather than guessing.
 * @param {any[]} matches  @param {{label: string | null, excludeId?: string | null, today?: string | null}} o
 * @returns {any | null}
 */
export function nextFixtureOf(matches = [], { label, excludeId = null, today = null } = {}) {
  if (!label) return null;
  const cands = matches.filter((m) => m.id !== excludeId && m.status === "upcoming" && m.homeLabel === label
    && (!today || (m.date ?? "") >= today));
  cands.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  return cands[0] ?? null;
}

// ── The amendment flow's delivery picker (SCRBRD-100 item 5) ──

/**
 * The deliveries of one innings a coach or scorer could name in a correction
 * request — every commentary line that is a real delivery (its key is the
 * ball's own event id, `e:<id>`, unsuffixed: a milestone line pushed for the
 * same ball carries the same id with a `#n` suffix and is not a second
 * delivery to pick), oldest first, so a form reads the over as it was bowled.
 * `targetKey` is exactly what `POST /matches/:id/amendments` wants.
 * @param {{innings: number, over: number, ball: number, key: string, text: string}[]} commentary
 * @param {number} inningsIndex
 */
export function deliveryOptions(commentary = [], inningsIndex) {
  return commentary
    .filter((c) => c.innings === inningsIndex && /^e:[^#]+$/.test(c.key))
    .map((c) => ({ key: c.key, over: c.over, ball: c.ball, text: c.text, targetKey: c.key.slice(2) }))
    .sort((a, b) => a.over - b.over || a.ball - b.ball);
}

// ── The commentary, grouped (the Commentary tab) ──

/**
 * The commentary newest first, in overs: each group is one over of one
 * innings, its lines newest first, with the over's own summary line pulled
 * out to head it.
 * @param {{innings: number, over: number, kind: string, key: string, text: string, ball: number}[]} items  deriveCommentary's, in order
 */
export function commentaryByOver(items = []) {
  /** @type {{key: string, innings: number, over: number, end: any, lines: any[]}[]} */
  const groups = [];
  for (const it of items) {
    let g = groups[groups.length - 1];
    if (!g || g.innings !== it.innings || g.over !== it.over) {
      g = groups.find((x) => x.innings === it.innings && x.over === it.over);
      if (!g) { g = { key: `${it.innings}:${it.over}`, innings: it.innings, over: it.over, end: null, lines: [] }; groups.push(g); }
    }
    if (it.kind === "over_end") g.end = it; else g.lines.push(it);
  }
  groups.sort((a, b) => a.innings - b.innings || a.over - b.over);
  return groups.reverse().map((g) => ({ ...g, lines: [...g.lines].reverse() }));
}

// ── The spectator's header (Stitch batch 1, Adopt 1, 3 and 11; 9 Dec 2026) ──

/** The states whose innings the band can speak for: play under way, stopped, or at the break. */
const BAND_STATES = new Set(["first_innings", "chase", "innings_break", "stopped"]);

/**
 * THE BAND OF LABELLED FIGURES in the Match Centre's header: up to four short
 * labels, each with its figure under it, while a one-innings-a-side match is
 * being played or is at its break. Every figure is the fold's own arithmetic
 * and team-level (no boy is named), so the band is the same for every reader
 * and could stand on a public page (docs/policy/PUBLIC_DATA.md L1).
 *
 *   first innings   Run rate · Partnership · Extras · Overs left
 *   innings break   Target · Overs · Required rate
 *   chase           Target · Run rate · Required rate · Partnership
 *
 * A target the umpires revised (a rain-shortened chase, `inn.revised.target`)
 * is labelled "Revised target". Nothing in a first innings until a ball or an
 * extra is on the board.
 *
 * In a chase's last two overs the required rate gives way to the balls left:
 * "Need 11 off 7" says it (SCRBRD-133 §3.3). A match with no over limit has no
 * overs left and no required rate. Nothing at all before the first innings,
 * once play has decided it, in a super over (its block is the Board's,
 * SCRBRD-114 phase 3b) or in a two-innings match (the lead is the status
 * sentence's). Labels are spelled out, as a family's screen spells them
 * (DESIGN_DIRECTION_SLICES slice 18); `say` is the figure in words, as a screen
 * reader hears it after its label ("14 runs off 8 balls").
 *
 * @param {any} match  a fixture row
 * @param {{innings?: any[], result?: any, conditions?: any} | null} [fold]  deriveMatch()'s, as statusSentence() takes it
 * @param {{result?: string | null}} [o]  the screen's own words for a decided match
 * @returns {{key: string, label: string, value: string, say: string}[]}
 */
export function figureBand(match, fold = null, { result = null } = {}) {
  if (!BAND_STATES.has(statusSentence(match, fold, { result }).state)) return [];
  const played = (fold?.innings ?? []).filter((i) => i && i.superOver == null);
  if (!played.length || played.length > 2 || twoInningsOf(played, fold?.conditions)) return [];
  const first = played[0];
  const inn = played[played.length - 1];
  const limit = inn.overs ?? match?.overs;
  const timed = formatKind(match?.format) === "declaration" || !Number.isInteger(limit);
  /** @type {{key: string, label: string, value: string, say: string}[]} */
  const out = [];
  /** @param {string} key @param {string} label @param {string | number | null | undefined} value @param {string} [say] */
  const add = (key, label, value, say) => { if (value != null && value !== "") out.push({ key, label, value: String(value), say: say ?? String(value) }); };
  const rate = (/** @type {any} */ x) => ((x?.balls ?? 0) > 0 ? rateText(x.runs ?? 0, x.balls) : null);
  const stand = () => {
    const cp = inn.curPartner;
    if (!cp || !inn.striker || !inn.nonStriker) return;
    add("partnership", "Partnership", `${cp.runs} (${cp.balls})`, `${count(cp.runs, "run", "runs")} off ${count(cp.balls, "ball", "balls")}`);
  };
  const target = targetOf(played) ?? first.runs + 1;
  const targetLabel = played[1]?.revised?.target != null ? "Revised target" : "Target";
  if (inningsPhase(played, fold?.result ?? null) === "Innings break") {
    const overs = timed ? null : played[1]?.overs ?? first.overs ?? match?.overs;
    add("target", targetLabel, target);
    if (overs) {
      add("overs", "Overs", overs);
      add("rrr", "Required rate", rateText(target, overs * 6));
    }
    return out;
  }
  if (played.length === 2) {
    add("target", targetLabel, target);
    add("crr", "Run rate", rate(inn));
    if (!timed) {
      const left = Math.max(0, limit * 6 - inn.balls);
      const need = Math.max(0, target - inn.runs);
      if (left > 12 && need > 0) add("rrr", "Required rate", rateText(need, left));
      else add("left", "Balls left", left);
    }
    stand();
    return out;
  }
  const extras = extrasOf(inn).total;
  if (!(inn.balls > 0) && !extras) return [];
  add("crr", "Run rate", rate(inn));
  stand();
  add("extras", "Extras", extras);
  if (!timed) {
    const left = Math.max(0, limit * 6 - inn.balls);
    add("left", "Overs left", oversOf(left));
  }
  return out;
}

/**
 * Does the browser's replay of the ball log agree with the server's own fold
 * of it? `innings` is this page's deriveMatch() over the log it read;
 * `server` is GET /api/matches/:id/result's `innings` (db/73
 * match_result_compute(): the log folded again in Postgres, one row an
 * innings, in order). They agree when there are as many innings, each with the
 * same runs, wickets and legal balls. Anything missing is not agreement: no
 * claim is made on half an answer.
 * @param {any[] | null | undefined} innings  @param {any[] | null | undefined} server
 */
export function replayAgrees(innings, server) {
  const mine = (innings ?? []).filter(Boolean);
  const theirs = (server ?? []).filter(Boolean);
  if (!mine.length || mine.length !== theirs.length) return false;
  return mine.every((x, k) => ["runs", "wickets", "balls"].every((f) => Number.isFinite(x[f]) && x[f] === theirs[k][f]));
}

/**
 * The stamp under the scores (Stitch Adopt 11): "Ball log #312 · replay
 * verified". `head` is the log's head (ball_event.seq, numbered per match),
 * the entry the figures on screen were replayed up to.
 *
 * "Replay verified" is claimed only for an answer read at this very log:
 * `seenAt`, the log's length when the server's answer was asked for, equal to
 * `at`, its length now, and replayAgrees() on the two. An answer read at an
 * earlier length is behind the figures on screen (a ball arrived and the
 * server is being asked again): it proves nothing about them, so it is never
 * compared, and the stamp keeps `last`, the last verified stamp, until the
 * answer for this log arrives. So a live board does not lose its stamp on
 * every ball, and no "verified" is ever said across two heads. An answer for
 * this log that disagrees, or none, gives the log entry alone. Null with no
 * log (a demonstration, or nothing yet written).
 * @param {{head?: number | null, innings?: any[] | null, server?: any[] | null, at?: number | null, seenAt?: number | null,
 *          last?: {head: number, verified: boolean, text: string} | null}} p
 * @returns {{head: number, verified: boolean, text: string} | null}
 */
export function logStamp({ head = null, innings = null, server = null, at = null, seenAt = null, last = null } = {}) {
  if (!Number.isInteger(head) || /** @type {number} */ (head) <= 0) return null;
  const h = /** @type {number} */ (head);
  const current = seenAt === at;
  if (!current && last?.verified) return last;
  const verified = current && replayAgrees(innings, server);
  return { head: h, verified, text: `Ball log #${h}${verified ? " · replay verified" : ""}` };
}

/**
 * The other games on now (Stitch Adopt 1), for the strip above the header:
 * the reader's own fixtures read (never a second read) narrowed to the live
 * fixtures other than this one that share a school with it. A family's screen
 * passes `school`, its child's own school (his roster row's), and the strip
 * keeps to that school alone: a fixture against another school a sibling
 * attends shares a school with this one, and so would otherwise bring that
 * school's other games in beside this child's match (GA-I20: two children at
 * two schools kept apart). With `school` given but not known (null), nothing.
 * In the read's order, at most `limit`.
 * @param {any[] | null | undefined} matches  @param {any} match  @param {{limit?: number, school?: string | null}} [o]
 */
export function otherLiveGames(matches, match, { limit = 6, school = undefined } = {}) {
  const ours = new Set((school !== undefined ? [school] : [match?.schoolId, match?.awaySchoolId]).filter(Boolean));
  if (!ours.size) return [];
  return (matches ?? []).filter((m) => m && m.id !== match?.id && m.status === "live"
    && (ours.has(m.schoolId) || (m.awaySchoolId != null && ours.has(m.awaySchoolId)))).slice(0, limit);
}
