import { DISMISSAL, hitForNone, isLegal, isMaiden, overEnded, overOf, placesOf, projectedTotal, rateText } from "@scrbrd/scoring";
import { RR, fmtOv, isOut } from "./format.js";
import { superOverBlock } from "../lib/superOver.js";
import { parWords } from "../lib/par.js";

/**
 * What the board shows, from the fold — pure, and light enough for any screen
 * to import without the pad behind it (the day sheet does; the pad re-exports
 * these from scorer/pad.jsx). DESIGN_DIRECTION §1: the score is drawn one way
 * everywhere, so it is worked out one way everywhere too.
 */

/**
 * The balls of an over as the board writes them, each of which Board draws as
 * a chip (ui/board.jsx chipFor): "·", "0" for one he hit and took no run off
 * (hitForNone()), "1"–"6", "W", and the extras with their
 * word — a wide or a no-ball alone is "wd" / "nb", with runs it shows the
 * delivery's runs ("2wd", "5nb"); byes and leg byes their runs ("2b", "1lb").
 * A no-ball's byes or leg byes are byes or leg byes (Law 21.15, db/52), not
 * no-ball runs, so that no-ball says both: "nb+4b", "nb+1lb". A wicket on a
 * wide or a no-ball (Law 22.9, 21.17) is the extra and the wicket: "wd+W",
 * "2wd+W", "3nb+W" — no ball of the over, and out. A run-out with runs made
 * first is both too, "1+W": the total moved, and the over says why.
 */
export function boardBall(b) {
  if (isOut(b) && (b.type === "Wd" || b.type === "Nb")) {
    const x = b.type === "Wd" ? "wd" : "nb";
    return `${b.value ? 1 + b.value : ""}${x}+W`;
  }
  if (isOut(b)) return b.value ? `${b.value}+W` : "W";
  if (b.type === "Wd") return b.value ? `${1 + b.value}wd` : "wd";
  if (b.type === "Nb" && b.value && (b.nbRuns === "byes" || b.nbRuns === "leg_byes")) return `nb+${b.value}${b.nbRuns === "byes" ? "b" : "lb"}`;
  if (b.type === "Nb") return b.value ? `${1 + b.value}nb` : "nb";
  if (b.type === "Pen") return `+${b.value}`;
  if (b.type === "B") return `${b.value}b`;
  if (b.type === "LB") return `${b.value}lb`;
  return b.value ? String(b.value) : hitForNone(b) ? "0" : "·";
}

/**
 * THE OVER on every scoreboard (TV_GRAPHICS §8, §9), from the fold and nothing
 * counted by a screen:
 *
 *   marks   its balls so far, as boardBall() writes them
 *   toCome  the places still empty: six to begin with, so a wide or a no-ball
 *           makes one more place than six; one where the umpire has another
 *           ball to come (Law 17.5); none once the innings is over, or its
 *           target reached, however few were bowled
 *   last    between overs, what the one just ended cost ("Last over 7 runs", "Maiden"),
 *           until the next over's bowler is named or its first ball bowled
 *   bowler  who bowled it, between overs: nobody is on
 *
 * An over ends when the fold says so (overEnded(): six that count, or the
 * umpire's word), never at a count of marks. Its cost is every run its
 * deliveries added, as the commentary's end-of-over line has it; a penalty
 * award is no delivery's. An innings known only by its figures has no over.
 * @param {any} inn  a folded innings  @param {{over?: boolean}} [o]  `over`: the chase is won
 * @returns {{marks: string[], toCome: number, last: {runs: number, maiden?: string} | null, bowler: string | null}}
 */
export function overOnBoard(inn, { over = false } = {}) {
  const done = over || inn.complete === true;
  const log = inn.overLog ?? [];
  const now = log.find((/** @type {any} */ o) => o.over === overOf(inn));
  const left = inn.overReopened ? 1 : 6 - ((inn.balls ?? 0) % 6);
  if (now) return { marks: now.balls.map(boardBall), toCome: done ? 0 : left, last: null, bowler: null };
  const before = log[log.length - 1];
  if (before && overEnded(before) && (done || inn.bowler == null)) {
    const runs = before.balls.reduce((/** @type {number} */ n, /** @type {any} */ b) => n + (b.value ?? 0) + (isLegal(b.type ?? "run") ? 0 : 1), 0);
    // A maiden by the fold's own rule, and only where no run came of it: an over of byes says its runs.
    const maiden = runs === 0 && isMaiden(before.balls, before.called === true) ? (before.balls.some(isOut) ? "Wicket maiden" : "Maiden") : null;
    return { marks: [], toCome: 0, last: { runs, ...(maiden ? { maiden } : {}) }, bowler: before.balls[before.balls.length - 1]?.bowlerId ?? null };
  }
  return { marks: [], toCome: done || (!before && inn.balls > 0) ? 0 : 6, last: null, bowler: null };
}

/**
 * The target, as a scorer says it: "Need 45 off 34". Null outside a chase.
 * @returns {{need: number, balls: number, rrr: string | null} | null}
 */
export function chaseLine(inn, target, overs) {
  if (target == null || !inn) return null;
  const balls = Math.max(0, overs * 6 - inn.balls);
  const need = target - inn.runs;
  return { need, balls, rrr: need > 0 && balls > 0 ? rateText(need, balls) : null };
}

/**
 * "AT THIS RATE": the total a first innings reaches if it keeps scoring at the
 * rate it has scored so far, to the end of its overs — runs, plus the runs
 * per ball so far times the balls still to come, rounded.
 *
 *     runs + (runs / balls) × (overs × 6 − balls)
 *
 * Plain arithmetic, stated as such: no weight for the wickets that have gone,
 * for the overs still to come or for the pitch, and no model. It is what the
 * run rate already on the board comes to, and nothing it claims to know more.
 * GA-I29 A0: one definition, @scrbrd/scoring scenario.mjs (S5 at the rate so
 * far), which the scenario panel and the "Projected" insight read too.
 *
 * NULL — the line is left off — when it would say nothing true or nothing
 * useful: in a second innings (the required rate is on the board), before
 * twelve legal balls have been bowled (A-D8, Kameel's Q3: one minimum for
 * every projection, on every surface; a first-ball wide is runs with no
 * ball), when the format has no over limit (a declaration or timed match),
 * when the innings has no overs to reckon against, and once the innings is
 * over (its total is on the board).
 * @param {any} inn  a folded innings (packages/scoring's replay)
 * @param {{overs?: number | null, chasing?: boolean, format?: unknown}} [o]
 *   `overs` the innings' limit (revised, if it was); `chasing` it is the second innings
 * @returns {number | null}
 */
export function atThisRate(inn, { overs = null, chasing = false, format = null } = {}) {
  if (!Number.isInteger(overs)) return null;
  return projectedTotal(inn, { overs, chasing, format })?.runs ?? null;
}

// ── SCRBRD-130 R1: the rain line (design §1, §5) ──
/**
 * What the board says about rain, or null: "Play stopped" while it is; the
 * innings' overs where the umpires moved them — "16 overs (revised from 20)",
 * the figure before read from the first stop that moved it, else "(revised)";
 * in a chase whose target the umpires set, "Target 134 from 16 overs
 * (revised)". The umpires' figures, from the fold; never a calculation.
 * @param {any} inn  a folded innings
 * @param {number | null} [target]  the chase's target, as the board reads it
 * @returns {string | null}
 */
export function rainLine(inn, target = null) {
  if (!inn) return null;
  const moved = (inn.interruptions ?? []).find((/** @type {any} */ i) => i.oversAtResume != null && i.oversAtResume !== i.oversAtStop);
  const oversRevised = inn.revised?.overs != null || moved != null;
  const targetRevised = target != null && inn.revised?.target != null;
  const parts = [];
  if (inn.stopped) parts.push("Play stopped");
  if (targetRevised) parts.push(`Target ${target} from ${inn.overs} overs (revised)`);
  else if (oversRevised) parts.push(`${inn.overs} overs (revised${moved && moved.oversAtStop !== inn.overs ? ` from ${moved.oversAtStop}` : ""})`);
  return parts.length ? parts.join(" · ") : null;
}
// ── end SCRBRD-130 R1 ──

// ── CRI-1.1: the last wicket, as a fixed row on the board ──
/**
 * The last wicket of an innings, as the board's fixed row writes it — "R
 * Naidoo c Smith b Jones 34 (25)": the batter, the scorecard's own dismissal
 * line and his figures. Every word is the fold's, so a page whose fold names
 * a boy by his position (the public page: publicLog.js gives the fold labels,
 * never names) says the position here too; nothing is looked up.
 *
 * The fold's fall of wickets says who went last by name only, so the batter
 * is found by reference where the fold has one: the last wicket that stood on
 * a delivery, or the last that fell with none (retired out, timed out) — the
 * one whose name and point in the innings match the fall of wickets' last
 * entry. A scorebook innings (no deliveries) falls back to the one batter out
 * under that name; two out under one name, and no row is drawn rather than a
 * guess.
 * @param {any} inn  a folded innings
 * @returns {{name: string, dismissal: string, runs: number, balls: number | null} | undefined}
 */
export function lastWicketOf(inn) {
  const who = lastOut(inn)?.who;
  if (!who || !who.dismissal) return undefined;
  return { name: who.name, dismissal: who.dismissal, runs: who.runs ?? 0, balls: who.balls ?? null };
}

/** The batter of the last wicket, by reference, and the ball it fell on (none: retired out, timed out). @param {any} inn */
function lastOut(inn) {
  const fow = inn?.fow ?? [];
  const last = fow[fow.length - 1];
  if (!last) return undefined;
  const out = (inn.batsmen ?? []).filter((b) => b.status === "out");
  const byId = (/** @type {unknown} */ id) => out.find((b) => b.id === id);
  // The last wicket on a delivery, and the legal balls bowled once it fell.
  const log = inn.ballLog ?? [];
  let k = log.length - 1;
  while (k >= 0 && !isOut(log[k])) k -= 1;
  const onBall = k >= 0 ? byId(log[k].dismissed ?? log[k].strikerId) : undefined;
  const ballsThen = k >= 0 ? log.slice(0, k + 1).reduce((/** @type {number} */ n, /** @type {any} */ b) => n + placesOf(b), 0) : null;
  const nbw = inn.nonBallWickets ?? [];
  const offBall = nbw.length ? byId(nbw[nbw.length - 1].batter) : undefined;
  const ballFits = onBall?.name === last.batsman && (last.overs == null || ballsThen == null || fmtOv(ballsThen) === last.overs);
  if (ballFits) return { who: onBall, ball: log[k] };
  if (offBall?.name === last.batsman) return { who: offBall, ball: null, how: nbw[nbw.length - 1].dismissal };
  const named = out.filter((b) => b.name === last.batsman);
  // Found by name alone (the fall's overs are written "4.6", the count's "5"): his ball, where the log's last wicket is his.
  return named.length === 1 ? { who: named[0], ball: named[0] === onBall ? log[k] : null } : undefined;
}

/**
 * THE WICKET (TV_GRAPHICS §10): the batter just out, and the place on the
 * board he keeps until the next one is named. The total and the wickets have
 * already moved; he stays where he stood for that ball (0 the striker's
 * place, 1 the other), greyed, with his final figures, and the batter still
 * in does not move, though the ends changed with the over.
 *
 * Nobody while both ends are filled or both empty, once the innings is over,
 * when the wicket was a batter who never reached the crease (timed out), or
 * when the end emptied since for a retirement: that end is nobody's to draw,
 * and a retirement is never said (SCRBRD-133 D8).
 * @param {any} inn  a folded innings
 * @returns {{who: any, slot: 0 | 1} | null}
 */
export function walkingOff(inn) {
  if (!inn || inn.complete || (inn.striker == null) === (inn.nonStriker == null)) return null;
  const last = lastOut(inn);
  if (!last || last.how === DISMISSAL.TIMED_OUT || last.who.id === (inn.striker ?? inn.nonStriker)) return null;
  const left = (inn.retirements ?? []).at(-1);
  if (left && !left.out && left.wickets === inn.wickets) return null;
  const struck = last.ball ? last.ball.strikerId === last.who.id : inn.striker == null;
  return { who: last.who, slot: struck ? 0 : 1 };
}
// ── end CRI-1.1 ──

/**
 * Everything the board shows, as Board's props. `inn` is a folded innings
 * (packages/scoring's replay, or the demo's seeded one); `target` and `overs`
 * as the chase line needs them; `par` (SCRBRD-133 G2) on the screens that say
 * par — {report, rates, rained, result, chasing} — and nothing on the pad.
 * A part the fold does not have is left out, and Board draws no row for it.
 * `lastWicket` (CRI-1.1) is lastWicketOf()'s, on every screen that draws the
 * board from here, the pad among them.
 *
 * `state` is how the match stands, the one part of `sub` that is drawn at full
 * strength beside the total (TV_GRAPHICS §9): what is needed, where the innings
 * stands against par, or — two innings a side — `lead`, ahead or behind
 * (superOver.js standingOf()). The rates are the rest of the line, and quiet.
 */
export function boardFromInnings(inn, { target = null, overs = 20, projected = null, par = undefined, lead = null } = {}) {
  if (!inn) return null;
  const st = inn.batsmen?.find((b) => b.id === inn.striker);
  const ns = inn.batsmen?.find((b) => b.id === inn.nonStriker);
  const crr = RR(inn.runs, inn.balls);
  const chase = chaseLine(inn, target, overs);
  const over = overOnBoard(inn, { over: chase != null && chase.need <= 0 });
  const bw = inn.bowlers?.find((b) => b.id === (inn.bowler ?? over.bowler));
  // A super over (SCRBRD-114 phase 3b, §4): its own block in place of the
  // rates — "Super over 1 · Need 4 off 4 · 2 wickets left of 2" — read from
  // the innings' own limits (one over, two wickets), whatever the caller's
  // overs and target: a match's are not a super over's.
  const block = superOverBlock(inn, { target });
  // `projected` is atThisRate()'s answer, passed by the screens that show it
  // (the Match Centre's and the public page's Summary): the pad and the day
  // sheet do not pass it, and draw the board as before.
  const rates = [crr !== "—" ? `CRR ${crr}` : null, chase?.rrr ? `RRR ${chase.rrr}` : null,
    projected != null ? `At this rate: ${projected}` : null].filter(Boolean).join(" · ");
  // SCRBRD-133 G2: a screen that shows par (the Match Centre's Summary, the
  // public page, the ground display) passes `par` — the server's report as
  // lib/par.js reportFor() matched it to this innings, the chase's rates and
  // whether rain touched the match — and the line says where the innings
  // stands against par, or what is needed and which way the rate is going
  // (lib/par.js parWords(), design §3.3). Where that has nothing to say the
  // line is as it was. The pad and the day sheet pass nothing.
  const said = par === undefined || block ? null : parWords({ inn, chasing: par?.chasing ?? target != null, target, overs,
    report: par?.report ?? null, rates: par?.rates ?? null, rained: par?.rained === true, result: par?.result ?? null });
  // A chase's words say "(revised)" or "(DLS)" themselves: of the rain line only "Play stopped" stays.
  const rain = said && target != null ? (inn.stopped ? "Play stopped" : null) : rainLine(inn, target);
  const need = !chase ? null : chase.need <= 0 ? "Target reached" : chase.balls > 0 ? `Need ${chase.need} off ${chase.balls}` : null;
  const state = block ? block.target : said ? said.split(" · ")[0] : need ?? lead;
  const sub = block ? block.line : [rain, said ?? [state, rates].filter(Boolean).join(" · ")].filter(Boolean).join(" · ") || null;
  // The stand in progress — the fold's `curPartner`: runs with the extras in,
  // as partnerships are reported, and legal balls — while both of the pair
  // are in. Between a wicket and the next batter there is no pair, and no row.
  const cp = inn.curPartner;
  // An innings that is closed has nobody on strike and no stand being made, on whichever screen still shows it.
  const partnership = st && ns && cp && !inn.complete ? { runs: cp.runs, balls: cp.balls } : undefined;
  // THE WICKET (TV_GRAPHICS §10): the batter just out keeps his place, greyed, until the next one is named.
  const gone = walkingOff(inn);
  const pair = !gone ? [st, ns] : gone.slot === 0 ? [gone.who, st ?? ns] : [st ?? ns, gone.who];
  return {
    team: inn.battingTeam, total: inn.runs, wickets: inn.wickets, overs: fmtOv(inn.balls), sub, state,
    // The id travels so a screen can key a row by the boy, not his name: two
    // batters shown by position are both "Batter" (PUBLIC_BY_TERMS §2.5).
    batters: pair.filter(Boolean).map((b) => ({ id: b.id, name: b.name, runs: b.runs, balls: b.balls, onStrike: b.id === inn.striker && !inn.complete,
      ...(b === gone?.who ? { out: true } : {}) })),
    partnership,
    bowler: bw ? { name: bw.name, wickets: bw.wickets, runs: bw.runs, overs: fmtOv(bw.balls), ...(inn.bowler == null && over.bowler != null ? { resting: true } : {}) } : undefined,
    thisOver: over.marks, toCome: over.toCome, lastOver: over.last,
    // CRI-1.1: "R Naidoo c Smith b Jones 34 (25)", once a wicket has fallen.
    lastWicket: lastWicketOf(inn),
  };
}
