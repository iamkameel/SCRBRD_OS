import { PHASE_NAMES, derivePhases, deriveMatch, formatKind, overEnded, voidedIds } from "@scrbrd/scoring";
import { boardBall, boardFromInnings, chaseLine, rainLine } from "../scorer/boardData.js";
import { RR, fmtOv, isOut } from "../scorer/format.js";
import { boardInnings, inningsBreak, oversOf, revisionNotice, sidesOf, teamOf, fieldingTeamOf } from "../lib/matchCentre.js";
import { chaseOf, matchInningsOf, standingOf, superOverBlock, superOverInPlay, superOverTitle, superOversOf, twoInningsPlayed } from "../lib/superOver.js";
import { TWO_OVERS, chaseRates, rainTouched, rateTrack, reportFor } from "../lib/par.js";

/**
 * What the ground display shows, from the fold (SCRBRD-133 §2.2) — pure, so
 * apps/web/test/rotation.test.mjs proves it over built logs without a browser.
 *
 * Every figure is the fold's (deriveMatch over the log the display was given:
 * the public projection on /display, the signed-in log on the Match Centre's
 * big screen). Every name is the innings' own — on /display the public
 * projection's label ("D Erasmus", or "Batter"), decided on the server (D3) —
 * and nothing here adds one, asks for one or says a reason: a retirement is
 * not a card (D8), a stop says rain or light and nothing about a boy.
 */

// ── What is on the board, and what holds ──

/**
 * The state the display draws: which innings is on the Board, its target and
 * overs, what holds the panel area (§2.2: pre-toss, innings break, result,
 * stopped), and which of the cycle's panels have something to show.
 * @param {{match: any, innings: any[], settled?: boolean}} o
 *   `innings` the fold's, played; `settled` the result stands (play has decided it)
 */
export function displayState({ match, innings, settled = false }) {
  const played = (innings ?? []).filter(Boolean);
  const complete = match?.status === "complete" || match?.status === "abandoned";
  const { index, atBreak } = boardInnings(played, settled ? {} : null);
  const inn = played[index] ?? null;
  const chase = chaseOf(played, index);
  const target = chase ? chase.target : null;
  const overs = inn?.overs ?? match?.overs ?? 20;
  /** @type {string | null} */
  let hold = null;
  if ((settled || complete) && played.length && !superOverInPlay(played, match?.status)) hold = "result";
  else if (inn?.stopped) hold = "stopped";
  else if (atBreak) hold = "break";
  else if (!played.length) hold = "pretoss";
  return { played, index, inn, target, overs, hold, available: availablePanels(inn) };
}

/**
 * Which panels of the cycle have something true to show (§2.2's "skipped
 * when"): the worm once an over is complete (G2), the partnership while a
 * pair is in, the over story once an over is complete, the bowling once a
 * ball has been bowled.
 * @param {any} inn  @returns {Set<string>}
 */
export function availablePanels(inn) {
  const out = new Set();
  if (!inn) return out;
  if ((inn.balls ?? 0) >= 6 && inn.summarised == null) out.add("worm");
  if (inn.striker && inn.nonStriker && !inn.complete) out.add("partnership");
  if ((inn.overLog ?? []).some(overEnded) || inn.balls >= 6) out.add("overs");
  if ((inn.bowlers ?? []).some((b) => b.balls > 0 || b.runs > 0)) out.add("bowling");
  return out;
}

/** The Board's props for the innings on it (scorer/boardData.js, as every screen draws it), its second line saying par (G2). */
export function boardOf(state, par = undefined) {
  return state.inn ? boardFromInnings(state.inn, { target: state.target, overs: state.overs, par, lead: standingOf(state.played, state.index) }) : null;
}

// ── Par and pressure (G2, §3) ──

/**
 * What the Board's second line and the rate track need about par, for the
 * innings on the board: the server's report when it speaks for exactly this
 * position (lib/par.js reportFor()), the chase's two required rates and
 * their direction (the log's own arithmetic, chaseRates()), whether rain
 * touched the match, and the result's words once play has decided it.
 * @param {{state: any, events: any[], fold: any, report: any, result?: string | null, settled?: boolean}} o
 */
export function parOf({ state, events, fold, report, result = null, settled = false }) {
  const inn = state.inn;
  if (!inn) return null;
  const chasing = state.index === 1 && state.target != null && inn.superOver == null;
  return {
    chasing,
    report: reportFor(report, inn, state.index),
    rates: chasing ? chaseRates(events ?? [], fold ?? {}, state.index) : null,
    rained: rainTouched(state.played, inn.conditions ?? null),
    result: settled ? result : null,
  };
}

/** The rate track's ticks (lib/par.js rateTrack()), for the Board band. @param {any} state @param {any} par @param {string | null} side */
export const trackOf = (state, par, side) => (par && state.inn
  ? rateTrack({ inn: state.inn, chasing: par.chasing, target: state.target, overs: state.overs, report: par.report,
                rates: par.rates, rained: par.rained, side }) : null);

// ── The band (redesign slice 23; Kameel, 9 Dec, Q3: "One panel, Stitch's top band") ──

/**
 * The labelled figures under the total, as the band of Stitch's pavilion
 * layout has them and nothing more: the current rate; in a chase the
 * required rate, with its direction once two overs are bowled; and par with
 * its margin where par applies — the ground's par in a first innings, the
 * DLS par in a chase rain touched ("Par 24 · +6"), each the rate track's own
 * figure (lib/par.js rateTrack()), so the two never differ. The chase itself
 * is the status sentence above the total ("… need 16 runs off 21 balls"),
 * not a figure here.
 *
 * `note` is what the umpires changed, in the rain line's words ("16 overs
 * (revised from 20)"; "Play stopped" is the sentence's to say), or a super
 * over's own block in place of the rates. No percentage and no projection
 * here: figures the log proves. (CRI-1.8's labelled par estimate is its own
 * line under the band, DisplayView.jsx.)
 * @param {any} state  displayState()'s  @param {any} [par]  parOf()'s  @param {any} [track]  trackOf()'s
 * @returns {{figures: {key: string, label: string, figure: string, note: string | null}[], note: string | null} | null}
 */
export function bandOf(state, par = null, track = null) {
  const inn = state?.inn;
  if (!inn) return null;
  const block = superOverBlock(inn, { target: state.target });
  if (block) return { figures: [], note: block.line };
  /** @type {{key: string, label: string, figure: string, note: string | null}[]} */
  const figures = [];
  const crr = RR(inn.runs, inn.balls);
  if (crr !== "—") figures.push({ key: "crr", label: "CRR", figure: crr, note: null });
  const chase = chaseLine(inn, state.target, state.overs);
  if (chase?.rrr) {
    const trend = (inn.balls ?? 0) >= TWO_OVERS ? par?.rates?.trend ?? null : null;
    figures.push({ key: "rrr", label: "RRR", figure: chase.rrr, note: trend });
  }
  if (track?.kind === "par") {
    figures.push({ key: "par", label: track.from.label === "par" ? "Par" : "DLS par", figure: track.from.text, note: track.gap ?? null });
  }
  const rain = rainLine(inn, state.target);
  const note = rain ? rain.split(" · ").filter((p) => p !== "Play stopped").join(" · ") || null : null;
  return { figures, note };
}

// ── Panel 2 · the partnership ──

/** Runs off the bat from one delivery: a run or a wicket ball's value, a no-ball's when it came off the bat. */
const offBat = (b) => {
  const t = b.type ?? "run";
  if (t === "run" || t === "W") return b.value ?? 0;
  if (t === "Nb" && b.nbRuns !== "byes" && b.nbRuns !== "leg_byes") return b.value ?? 0;
  return 0;
};

/**
 * The stand in progress: the pair by label, its runs and balls (the fold's
 * curPartner — extras in, as stands are reported), each batter's share off
 * the bat, its run rate; and the innings' finished stands with the wicket each
 * ended at. Null while there is no pair.
 * @param {any} inn
 */
export function partnershipPanel(inn) {
  const cp = inn?.curPartner;
  if (!inn || !inn.striker || !inn.nonStriker || !cp) return null;
  const pair = [inn.striker, inn.nonStriker];
  // Each batter's share: what he made off the bat since the stand began —
  // the deliveries back to the last wicket, faced by one of the pair.
  const share = new Map(pair.map((id) => [id, { runs: 0, balls: 0 }]));
  const log = inn.ballLog ?? [];
  for (let i = log.length - 1; i >= 0; i--) {
    const b = log[i];
    if (isOut(b) || !share.has(b.strikerId)) break;
    const s = share.get(b.strikerId);
    s.runs += offBat(b);
    if (b.type !== "Wd") s.balls += 1;
  }
  const who = (id) => {
    const b = (inn.batsmen ?? []).find((x) => x.id === id);
    return { id, name: b?.name ?? "Batter", runs: share.get(id).runs, balls: share.get(id).balls };
  };
  return {
    wicket: (inn.wickets ?? 0) + 1,
    runs: cp.runs, balls: cp.balls, rate: RR(cp.runs, cp.balls),
    batters: pair.map(who),
    extras: Math.max(0, cp.runs - pair.reduce((t, id) => t + share.get(id).runs, 0)),
    earlier: (inn.partnerships ?? []).map((p) => ({ wicket: p.wicket, runs: p.runs, balls: p.balls, names: `${p.bat1} and ${p.bat2}` })),
  };
}

// ── Panel 3 · the over story (static rows, §6.2's display form) ──

/**
 * The innings' score at the end of each over, by folding the log to that
 * over's last delivery — exact, penalties and all, because it is the fold's
 * own figure and not a sum made here. `events` the match's log as folded;
 * `n` the innings' place in the match.
 * @param {any[]} events  @param {any} fold  @param {number} n  @param {any} inn  @param {number[]} overs
 * @returns {Map<number, {runs: number, wickets: number}>}
 */
export function scoresAtOverEnds(events, fold, n, inn, overs) {
  const out = new Map();
  if (!events?.length || !inn) return out;
  const voided = voidedIds(events);
  const at = new Map(events.map((e, i) => [e.id, i]));
  for (const over of overs) {
    const balls = (inn.overLog ?? []).find((o) => o.over === over)?.balls ?? [];
    const last = balls[balls.length - 1];
    const i = last ? at.get(last.id) : undefined;
    if (i == null) continue;
    const prefix = events.filter((e, k) => (k <= i ? !voided.has(e.id) : e.kind === "void"));
    const f = deriveMatch(prefix, fold ?? {}).innings[n];
    if (f) out.set(over, { runs: f.runs, wickets: f.wickets });
  }
  return out;
}

/**
 * The last six overs, newest first: the over's number, its bowler by label,
 * its balls as the Board's chips, its runs and wickets ("7 · 1W"; a maiden
 * "M", a wicket maiden "WM") and the score after it. The over in progress is
 * the first row, with the score as it stands.
 * @param {any} inn  @param {{events?: any[], fold?: any, n?: number, rows?: number}} [o]
 */
export function overRows(inn, { events = [], fold = {}, n = 0, rows = 6 } = {}) {
  if (!inn) return [];
  const log = (inn.overLog ?? []).slice(-rows).reverse();
  const done = log.filter(overEnded).map((o) => o.over);
  const scores = scoresAtOverEnds(events, fold, n, inn, done);
  const nameOf = (id) => (inn.bowlers ?? []).find((b) => b.id === id)?.name ?? "Bowler";
  return log.map((o, k) => {
    const runs = o.balls.reduce((t, b) => t + (b.type === "Wd" || b.type === "Nb" ? 1 : 0) + (b.value ?? 0), 0);
    const wickets = o.balls.filter(isOut).length;
    const complete = overEnded(o);
    const conceded = o.balls.reduce((t, b) => t + (b.type === "Wd" || b.type === "Nb" ? 1 : 0)
      + (b.type === "B" || b.type === "LB" || (b.type === "Nb" && (b.nbRuns === "byes" || b.nbRuns === "leg_byes")) ? 0 : (b.value ?? 0)), 0);
    const maiden = complete && conceded === 0;
    const figure = maiden ? (wickets ? "WM" : "M") : `${runs}${wickets ? ` · ${wickets}W` : ""}`;
    const score = complete ? scores.get(o.over) : k === 0 ? { runs: inn.runs, wickets: inn.wickets } : null;
    const bowlers = [...new Set(o.balls.map((b) => b.bowlerId).filter(Boolean))];
    return {
      over: o.over + 1, current: !complete && k === 0,
      bowler: bowlers.length ? bowlers.map(nameOf).join(", ") : "Bowler",
      chips: o.balls.map(boardBall), figure, runs, wickets,
      score: score ? `${score.runs}/${score.wickets}` : null,
    };
  });
}

// ── Panel 4 · bowling ──

/**
 * ONE TABLE FOR THE BOWLERS (TV_GRAPHICS §10; Kameel, 27 Dec 2026): every
 * bowler of the innings in the order he came on, with his overs, maidens,
 * runs, wickets and economy, and `now` on the one bowling. Between overs
 * nobody is bowling and nobody is lit. Null before a ball is bowled.
 * @param {any} inn
 * @returns {{bowlers: {id: string, name: string, overs: string, maidens: number, runs: number, wickets: number, economy: string, now: boolean}[]} | null}
 */
export function bowlingPanel(inn) {
  const bowlers = (inn?.bowlers ?? []).filter((b) => b.balls > 0 || b.runs > 0 || b.id === inn.bowler);
  if (!bowlers.some((b) => b.balls > 0 || b.runs > 0)) return null;
  return { bowlers: bowlers.map((b) => ({ id: b.id, name: b.name, overs: fmtOv(b.balls), maidens: b.maidens ?? 0, runs: b.runs, wickets: b.wickets,
    economy: RR(b.runs, b.balls), now: !inn.complete && inn.bowler === b.id })) };
}

// ── Panel 7 · the fall of a wicket (an interrupt) ──

/**
 * The wicket that just fell: the batter's label, his score and how he was
 * out (the scorecard's line), the stand that ended, the score at the fall,
 * and the new batter once he is in. Null before the first wicket.
 * @param {any} inn
 */
export function fallOfWicket(inn) {
  const f = (inn?.fow ?? []).at(-1);
  if (!f) return null;
  const out = [...(inn.batsmen ?? [])].reverse().find((b) => b.status === "out" && b.name === f.batsman)
    ?? [...(inn.batsmen ?? [])].reverse().find((b) => b.status === "out");
  const stand = (inn.partnerships ?? []).at(-1) ?? null;
  const ended = stand ? new Set([stand.bat1, stand.bat2]) : new Set();
  const newcomer = [inn.striker, inn.nonStriker].map((id) => (inn.batsmen ?? []).find((b) => b.id === id))
    .find((b) => b && !ended.has(b.name) && (b.balls ?? 0) === 0) ?? null;
  return {
    wicket: f.wickets, score: `${f.runs}/${f.wickets}`, overs: f.overs,
    batter: out ? { name: out.name, runs: out.runs, balls: out.balls, how: out.dismissal ?? null } : { name: f.batsman, runs: null, balls: null, how: null },
    stand: stand ? { runs: stand.runs, balls: stand.balls, names: `${stand.bat1} and ${stand.bat2}` } : null,
    next: newcomer ? newcomer.name : null,
  };
}

// ── Panel 8 · the innings break ──

/** An innings' three parts, as a ground says them (packages/scoring phases.mjs holds where each begins and ends). */
const PART = Object.freeze({ powerplay: "Opening overs", middle: "Middle overs", death: "Last overs" });

/**
 * HOW THE INNINGS WAS BUILT (TV_GRAPHICS §10, decision 3): its opening, middle
 * and last overs, each with the overs it ran, its runs, wickets and rate, as
 * derivePhases() folds them from the same innings the Board draws. A
 * limited-overs innings only: a declaration or timed match has no such parts,
 * nor has an innings known only by its figures. A part not reached is left out.
 * @param {any} match  @param {any} inn
 * @returns {{key: string, label: string, overs: string, runs: number, wickets: number, rate: string}[]}
 */
export function builtRows(match, inn) {
  if (!inn || !(inn.ballLog ?? []).length || formatKind(match?.format) === "declaration" || twoInningsPlayed([inn])) return [];
  const phases = derivePhases(inn);
  if (!phases) return [];
  return PHASE_NAMES.map((n) => phases[n]).filter((x) => x.played && x.balls > 0).map((x) => ({ key: x.name, label: PART[x.name], overs: x.overs.replace(/^(\d+)-\1$/, "$1"),
    runs: x.runs, wickets: x.wickets, rate: x.runRate != null ? x.runRate.toFixed(2) : "–" }));
}

/**
 * HOW THE WICKETS FELL, all of them, by over (TV_GRAPHICS §4, §10, decision 6):
 * a place for each wicket the side could lose, the ones that fell with the
 * score and the over, the batter by the fold's own label and his runs where
 * one batter is out under that name; the ones still standing empty (`null`).
 * @param {any} inn
 * @returns {({wicket: number, score: string, overs: string, name: string, runs: number | null} | null)[]}
 */
export function fellRows(inn) {
  const fow = inn?.fow ?? [];
  const places = Math.max(fow.length, Math.min(10, Math.max(1, (inn?.sideSize ?? 11) - 1)));
  const out = (inn?.batsmen ?? []).filter((b) => b.status === "out");
  return Array.from({ length: places }, (_, i) => {
    const f = fow[i];
    if (!f) return null;
    const named = out.filter((b) => b.name === f.batsman);
    return { wicket: f.wickets, score: `${f.runs}/${f.wickets}`, overs: String(f.overs), name: f.batsman, runs: named.length === 1 ? named[0].runs ?? 0 : null };
  });
}

/**
 * The chase's target in words, how the first innings was built and how its
 * wickets fell, then its facts (lib/matchCentre.js inningsBreak, as the
 * Summary tab's card has them).
 * @param {any} match  @param {any[]} played
 */
export function breakPanel(match, played) {
  const first = played[0];
  if (!first) return null;
  // A Two-Day's break after the first innings sets no target (chaseOf()).
  const target = twoInningsPlayed(played) ? null : (chaseOf(played, 1)?.target ?? first.runs + 1);
  return {
    words: target == null ? `${fieldingTeamOf(match, first).full} to bat`
      : `${fieldingTeamOf(match, first).full} need ${target} to win from ${first.overs ?? match?.overs ?? 20} overs`,
    line: `${teamOf(match, first).full} ${first.runs}/${first.wickets} (${oversOf(first.balls)})`,
    facts: inningsBreak(first),
    built: builtRows(match, first),
    fell: fellRows(first),
  };
}

// ── The match summary (TV_GRAPHICS §10) ──

/**
 * THE MATCH SUMMARY: each of the match's innings, one under the other: the
 * side and its total, then its four best batters (by runs, then fewest balls;
 * `notOut` for the star) beside the four best bowlers against it (by wickets,
 * then fewest runs). Four and four, whatever happened: the story, read in
 * five seconds. `line` is the state of the match, in words the screen already
 * has: the result, the break's target, the chase, or who is ahead. A super
 * over is the Result panel's, not this.
 * @param {any} match  @param {any[]} played  @param {{words?: string | null, state?: string | null}} [o]
 *   `words` the result as the page says it; `state` how the match stands on the Board
 */
export function summaryPanel(match, played, { words = null, state = null } = {}) {
  const own = matchInningsOf(played).filter(Boolean);
  if (!own.length) return null;
  const two = twoInningsPlayed(played);
  const nth = ["1st", "2nd"];
  const seen = new Map();
  return {
    innings: own.map((inn, i) => {
      const side = teamOf(match, inn);
      const k = seen.get(side.full) ?? 0;
      seen.set(side.full, k + 1);
      return {
        key: i, side: side.full, which: two ? `${nth[k] ?? `${k + 1}th`} innings` : null,
        total: `${inn.runs}/${inn.wickets}`, overs: oversOf(inn.balls),
        batters: [...(inn.batsmen ?? [])].filter((b) => (b.balls ?? 0) > 0 || (b.runs ?? 0) > 0)
          .sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, 4)
          .map((b) => ({ id: b.id, name: b.name, runs: b.runs, balls: b.balls, notOut: b.status !== "out" && b.status !== "retired" })),
        bowlers: [...(inn.bowlers ?? [])].filter((b) => (b.balls ?? 0) > 0)
          .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 4)
          .map((b) => ({ id: b.id, name: b.name, wickets: b.wickets, runs: b.runs, overs: fmtOv(b.balls) })),
      };
    }),
    line: words ?? state ?? (own.length === 1 && own[0].complete ? breakPanel(match, played)?.words ?? null : null),
  };
}

/**
 * THE WHOLE SIDE'S RUNS BY AREA (PUBLIC_DATA.md L7; decision 6): per innings
 * and sector, the scoring shots and the runs off the bat, never one pupil's.
 * On the ground display they are the server's own (public_shot_sectors(), the
 * public page's read); signed in, the same sum over the fold, by the same
 * rule. The sector is the field as the scorer's graphic drew it for whoever
 * faced, so a side of both hands has no one off side: none is written.
 * @param {any[]} played
 * @returns {{innings: number, sector: number, shots: number, runs: number}[]}
 */
export function sideSectors(played) {
  const out = [];
  (played ?? []).forEach((inn, i) => {
    const by = new Map();
    for (const b of inn?.ballLog ?? []) {
      const t = b.type ?? "run";
      if (b.seg == null || !((b.value ?? 0) > 0) || !(t === "run" || t === "W" || (t === "Nb" && b.nbRuns !== "byes" && b.nbRuns !== "leg_byes"))) continue;
      const s = by.get(b.seg) ?? { innings: i, sector: b.seg, shots: 0, runs: 0 };
      s.shots += 1; s.runs += b.value;
      by.set(b.seg, s);
    }
    out.push(...[...by.values()].sort((a, b) => a.sector - b.sector));
  });
  return out;
}

/**
 * The side's areas as the panel draws them, an innings at a time: the twelve
 * sectors with each one's share of the most, and the words under them. Null
 * where no scoring shot of the match's innings carries a place.
 * @param {any} match  @param {any[]} played  @param {{innings: number, sector: number, shots: number, runs: number | null}[] | null | undefined} sectors
 */
export function areasPanel(match, played, sectors) {
  const own = matchInningsOf(played);
  const sides = own.map((inn, i) => {
    const mine = (sectors ?? []).filter((s) => s.innings === i && s.sector != null && s.sector >= 0 && s.sector < 12);
    if (!inn || !mine.length) return null;
    // Once the match is over the server says how many shots, and no runs (db/262).
    const byRuns = mine.every((s) => s.runs != null), of = (/** @type {any} */ s) => (byRuns ? s?.runs : s?.shots) ?? 0;
    const most = Math.max(1, ...mine.map(of));
    const runs = mine.reduce((n, s) => n + (s.runs ?? 0), 0), shots = mine.reduce((n, s) => n + s.shots, 0);
    return { key: i, side: teamOf(match, inn).full, share: Array.from({ length: 12 }, (_, k) => of(mine.find((s) => s.sector === k)) / most),
      words: `${byRuns ? `${runs} ${runs === 1 ? "run" : "runs"} from ` : ""}${shots} scoring ${shots === 1 ? "shot" : "shots"} with a place` };
  }).filter(Boolean);
  return sides.length ? { sides } : null;
}

/**
 * The pages a hold turns through, a dwell each (rotation.js pageAt()): at the
 * innings break how it was built, how the wickets fell and the summary; at
 * the result the result, the summary and the sides' areas. A page with
 * nothing true to show is left out, as a panel is. Before the match and at
 * the break, when nothing is being played, the logo turns over as the last page.
 * @param {string | null} hold  @param {{match: any, played: any[], sectors?: any[] | null}} o
 * @returns {string[]}
 */
export function holdPages(hold, { match, played, sectors = null }) {
  if (hold === "break") return ["break", ...(played[0]?.fow?.length ? ["fell"] : []), "summary", "logo"];
  if (hold === "pretoss") return ["pretoss", "logo"];
  if (hold === "result") return ["result", ...(summaryPanel(match, played) ? ["summary"] : []), ...(areasPanel(match, played, sectors) ? ["areas"] : [])];
  return hold ? [hold] : [];
}

// ── Panel 9 · the result ──

/**
 * The result's words, each of the match's innings as a line, and a super
 * over's block under them when there was one.
 * @param {any} match  @param {any[]} played  @param {string | null} words  the result as the page says it
 */
export function resultPanel(match, played, words) {
  const own = matchInningsOf(played);
  return {
    words: words ?? null,
    lines: own.map((inn) => `${teamOf(match, inn).full} ${inn.runs}/${inn.wickets} (${oversOf(inn.balls)})`),
    superOvers: superOversOf(played).map((p) => ({
      title: superOverTitle(p.n),
      lines: p.innings.map((inn) => `${teamOf(match, inn).full} ${inn.runs}/${inn.wickets}`),
    })),
  };
}

// ── Panel 10 · stopped ──

/** "14:32", Johannesburg time, or null. @param {number | null | undefined} ms */
export function clockAt(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  try {
    return new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ms));
  } catch { return null; }
}

/**
 * "Play stopped (rain) at 12.3 ov, 87/3, 14:32", and the revised figures
 * where the umpires set them (revisionNotice, as the banner says it).
 * @param {any} inn
 */
export function stoppedPanel(inn) {
  const s = inn?.stopped;
  if (!s) return null;
  const why = { rain: "rain", bad_light: "bad light", wet_ground: "a wet ground" }[s.reason] ?? null;
  const at = clockAt(s.at);
  return {
    words: `Play stopped${why ? ` (${why})` : ""} at ${s.over}.${s.ball} ov, ${s.runs}/${s.wickets}${at ? `, ${at}` : ""}`,
    revised: inn.revised && (inn.revised.overs != null || inn.revised.target != null) ? revisionNotice({ ...inn, stopped: null })?.text ?? null : null,
  };
}

// ── Panel 11 · before the toss ──

/** The sides, the ground, the start and the format, from the header. @param {any} match */
export function pretossPanel(match) {
  const sides = sidesOf(match);
  let start = null;
  if (match?.startsAt) {
    try {
      start = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long",
        hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(match.startsAt));
    } catch { start = null; }
  }
  return {
    sides: `${sides.home.full} v ${sides.away.full}`,
    rows: [["Ground", match?.venue ?? null], ["Start", start],
      ["Format", [match?.format, match?.overs ? `${match.overs} overs a side` : null].filter(Boolean).join(" · ") || null]]
      .filter(([, v]) => v),
  };
}

// ── The settings in the URL (D14) ──

/**
 * The display's three settings, from its address: `?theme=daylight`,
 * `?dwell=long`, `?motion=reduce`. Anything else is the default — Floodlit,
 * Normal, motion on. Nothing is stored and nothing is counted (§1.3).
 * @param {string} search  location.search
 */
export function displaySettings(search) {
  const q = new URLSearchParams(search ?? "");
  return {
    theme: q.get("theme") === "daylight" ? "daylight" : "floodlit",
    dwell: q.get("dwell") === "long" ? "long" : "normal",
    reduceMotion: q.get("motion") === "reduce",
  };
}

/**
 * The display's address with its settings, for the setup section's link and
 * QR code. Defaults are left out, so the plain link is the plain address.
 * @param {string} origin  @param {string} matchId  @param {{theme?: string, dwell?: string, reduceMotion?: boolean}} s
 */
export function displayUrl(origin, matchId, s = {}) {
  const q = new URLSearchParams();
  if (s.theme === "daylight") q.set("theme", "daylight");
  if (s.dwell === "long") q.set("dwell", "long");
  if (s.reduceMotion) q.set("motion", "reduce");
  const qs = q.toString();
  return `${origin}/display/${matchId}${qs ? `?${qs}` : ""}`;
}

/**
 * Daylight's board.dim (§2.6, D14; A6: to be measured on a real pavilion TV
 * in sun). About 10:1 on the board's face where board.dim is 6.3:1. The
 * board's black, white and lime do not move (DESIGN_DIRECTION decision 6).
 */
export const DAYLIGHT_DIM = "#b8c0cc";
