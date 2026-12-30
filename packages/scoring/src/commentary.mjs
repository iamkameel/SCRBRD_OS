/**
 * SCRBRD — commentary, from the log (SCRBRD-098).
 *
 * One line per delivery, and a line for everything else a scorer records:
 * wickets, milestones, a bowler coming on, a batter coming in, the end of an
 * over, the end of an innings, a revision, penalty runs. Pure and
 * deterministic: the same events give the same lines on every device,
 * offline, free, and on a replay of a finished match. The pad's Commentary
 * card and the Match Centre's Commentary tab draw the same lines, so the
 * scorer and the ground read the same words.
 *
 * WHERE THE FACTS COME FROM
 * ─────────────────────────
 * The fold. Each innings is walked with foldSteps() (replay.mjs) — the fold
 * itself, handed out one event at a time — so a figure in a line is the
 * figure the scorecard shows at that point, and no rule of the game is
 * written a second time here. A void, and whatever it undoes, has no line,
 * because the fold drops both: an amendment reads as the corrected history.
 * Penalty runs awarded to a fielding side are credited across innings by the
 * match's own rule (penaltyCredits()), so "Westville start their innings on
 * 5" is the fold's figure, not this module's.
 *
 * WHERE THE NAMES COME FROM
 * ─────────────────────────
 * The caller, and nowhere else. Every player reference on an event — an id,
 * or a name the scorer typed for someone SCRBRD holds no row for, or the
 * fielder's name as the wicket sheet wrote it — goes through `nameOf(ref,
 * role)`, and what it returns is what the line says. The squads on
 * innings_start carry names, and the fold writes them into its batters and
 * bowlers; this module reads neither. So a signed-in screen passes the names
 * its reader may see, and a public page (PUBLIC_DATA L2/L4) passes
 * publicName()'s answer or a role word — "the batter", "the bowler". With no
 * `nameOf` at all, every person is a role word.
 *
 * Health and discipline (PUBLIC_DATA §3) are words too: "retires hurt" and a
 * bowler taken off injured or suspended are said only when the caller passes
 * `sensitive: true`. Otherwise a retirement reads "retires, not out" and a
 * change of bowler mid-over gives no reason.
 *
 * THE WORDS
 * ─────────
 * Plain, warm, factual, in the cricket English of a South African ground. A
 * line may vary its wording, but the choice is seeded by the event's own key,
 * so the same event always reads the same way. Nothing is said that the log
 * does not record: no line on the length of a ball, the crowd or a batter's
 * intent. A shot and where it went are named only when the scorer recorded
 * them (words.mjs); an id the vocabulary does not know says nothing rather
 * than itself. No line uses a pronoun for a player.
 *
 * A PUBLIC PAGE'S BALL (SCRBRD-139, Kameel 2026-10-01: "name the shot and
 * where it went"). A signed-out browser never holds a coordinate
 * (PUBLIC_DATA L7). The server turns each ball's placement into the word
 * this module would say for it — ballAreas(), the same fold, the same hand
 * and the same areaOf() as the line itself — and sends `area`, that word,
 * in place of theta, radius and seg. areaOf() reads `area` only when the
 * ball carries no placement of its own and only when it is one of
 * AREA_WORDS, so the public line and the signed-in line for the same ball
 * are one string (commentary.test.mjs K).
 */

import { KIND, BALL_TYPE, ILLEGAL, NB_RUNS, RUN_OUT_END, DISMISSAL, INNINGS_END_REASON, PENALTY_REASON,
  penaltyReasonWords, BOWLER_CHANGE_REASON, normaliseDismissal, normalisePenaltyReason, runsOffBat } from "./events.mjs";
import { deriveMatch, foldSteps, penaltyCredits, retirementDismissal, isMaiden, fmtOvers, isKeeperRef, keeperOf } from "./replay.mjs";
import { countsInOver, isFairBall, isUmpiresBall, OVER_CALL, isWicketBall, boundaryHit, hitForNone } from "./events.mjs";
import { deriveFacts, MOMENT_KIND } from "./facts.mjs";   // Recognition R1: the milestones are the facts'
import { byInningsOf, standing } from "./undo.mjs";
import { positionName, sectorOf, batHandOf, SECTORS } from "./placement.mjs";
import { CONTACT_WORDS, SHOT_WORDS, NO_STROKE, SECTOR_WORDS } from "./words.mjs";
import { revisedTargetSuffix } from "./result.mjs";   // SCRBRD-130 R1

/** @import { LogEvent } from "./events.mjs" */
/** @import { Innings, BallLogEntry } from "./replay.mjs" */

/**
 * What each line is. A screen styles by it (a four, a wicket) and groups by
 * `innings` and `over`; the words are in `text`.
 */
export const COMMENTARY_KIND = Object.freeze({
  INNINGS_START: "innings_start",
  NEW_BATTER: "new_batter",
  BOWLER: "bowler",                 // a bowler on for the first time, or back for a new spell
  BOWLER_CHANGE: "bowler_change",   // a bowler taking over during an over (Law 17.8)
  KEEPER: "keeper",                 // the wicket-keeper named, or the gloves changing hands (SCRBRD-126)
  BALL: "ball",
  FOUR: "four",
  SIX: "six",
  WICKET: "wicket",
  MILESTONE: "milestone",
  OVER_END: "over_end",
  PENALTY: "penalty",
  PENALTY_CREDIT: "penalty_credit", // an innings opening on runs awarded while its side was fielding
  SHORT_RUNNING: "short_running",
  RETIRE: "retire",
  REVISION: "revision",
  INNINGS_END: "innings_end",
  INTERRUPTION: "interruption",     // play stopped, or resumed (SCRBRD-130 R1)
});

/**
 * CRI-2.1: the Commentary's chips. Each but ALL keeps the lines of one kind,
 * and only the kinds the scorecard counts: a WICKET line is a wicket that
 * stood (the fold's innings `wickets`, a free hit's saved batter being a
 * BALL line), a FOUR or SIX line a boundary off the bat (the batters' 4s and
 * 6s: boundaryHit(), F7). commentary.test.mjs group M holds each chip to the
 * fold, line for line.
 */
export const COMMENTARY_FILTER = Object.freeze({ ALL: "all", WICKETS: "wickets", FOURS: "fours", SIXES: "sixes" });

/** @type {Readonly<Record<string, string>>} */
const FILTER_KIND = Object.freeze({
  [COMMENTARY_FILTER.WICKETS]: COMMENTARY_KIND.WICKET,
  [COMMENTARY_FILTER.FOURS]: COMMENTARY_KIND.FOUR,
  [COMMENTARY_FILTER.SIXES]: COMMENTARY_KIND.SIX,
});

/**
 * The event a line was told from, by its key: `e:<id>` for an event's first
 * line, `e:<id>#<n>` for the lines after it (a milestone the ball brought
 * up). Null for a line with no event id (an over's summary, an innings' end,
 * an event with no id).
 * @param {string | null | undefined} key
 * @returns {string | null}
 */
export function lineEventId(key) {
  if (typeof key !== "string" || !key.startsWith("e:")) return null;
  const m = /^e:(.+?)(?:#\d+)?$/.exec(key);
  return m ? m[1] : null;
}

/**
 * Does this line pass the filter? `filter` is a chip (COMMENTARY_FILTER), or
 * `{ids}`: the events with those ids, each by its own first line (a ball's
 * line, not a milestone it brought up; a penalty's award) — the balls and
 * awards a chart's bar or sector drew (CRI-2.3).
 * @param {{kind: string, key: string}} item
 * @param {string | {ids: ReadonlySet<string> | readonly string[]} | null | undefined} filter
 */
export function commentaryMatches(item, filter) {
  if (filter == null || filter === COMMENTARY_FILTER.ALL) return true;
  if (typeof filter === "object") {
    const id = lineEventId(item.key);
    if (id == null || item.key !== `e:${id}`) return false;
    const ids = filter.ids;
    return ids instanceof Set ? ids.has(id) : /** @type {readonly string[]} */ (ids).includes(id);
  }
  const kind = FILTER_KIND[filter];
  return kind != null && item.kind === kind;
}

/**
 * The lines a chip keeps, in their order.
 * @template {{kind: string, key: string}} T
 * @param {T[]} items
 * @param {Parameters<typeof commentaryMatches>[1]} filter
 * @returns {T[]}
 */
export function filterCommentary(items = [], filter = COMMENTARY_FILTER.ALL) {
  if (filter == null || filter === COMMENTARY_FILTER.ALL) return items;
  const f = typeof filter === "object" && !(filter.ids instanceof Set) ? { ids: new Set(filter.ids) } : filter;
  return items.filter((x) => commentaryMatches(x, f));
}

/**
 * How many lines each chip keeps, for its label ("Wickets 7").
 * @param {{kind: string}[]} items
 * @returns {{wickets: number, fours: number, sixes: number}}
 */
export function commentaryCounts(items = []) {
  let wickets = 0, fours = 0, sixes = 0;
  for (const x of items) {
    if (x.kind === COMMENTARY_KIND.WICKET) wickets++;
    else if (x.kind === COMMENTARY_KIND.FOUR) fours++;
    else if (x.kind === COMMENTARY_KIND.SIX) sixes++;
  }
  return { wickets, fours, sixes };
}

/**
 * Who a reference is, in the line: the part the person is playing at that
 * moment. A role word is what the line says when the caller names nobody.
 * @typedef {"striker" | "non_striker" | "batter" | "bowler" | "fielder" | "keeper"} CommentaryRole
 */
/** @type {Readonly<Record<CommentaryRole, string>>} */
export const ROLE_WORDS = Object.freeze({
  striker: "the striker", non_striker: "the non-striker", batter: "the batter",
  bowler: "the bowler", fielder: "a fielder", keeper: "the keeper",
});

/**
 * One line.
 * @typedef {object} CommentaryItem
 * @property {number} innings  the innings number, as on the events (0 is the first)
 * @property {number} over     0-based: the over this line belongs to
 * @property {number} ball     the ball of that over, as the scorer writes it (the 3 of
 *   "5.3"): a wide or a no-ball takes the number of the ball still to come;
 *   0 before the over's first ball, 6 at its end
 * @property {string} kind     one of COMMENTARY_KIND
 * @property {string} text
 * @property {string} key      stable across re-renders: from the event's id where it
 *   has one, and its place in the log where it has not
 * @property {LineMoment} [moment]  a milestone, a penalty or a revision line only: what it is, as
 *   a fact (deriveFacts()'s moment, the stand's mark, the award's side), so a
 *   reader can tell a fifty from a five-for without reading the words
 *   (apps/web lib/moments.js, SCRBRD-133 §5.2). Players by the log's own ids
 */

/**
 * @typedef {{kind: "batter_mark", player: string, mark: number, balls: number}
 *   | {kind: "partnership", mark: number, bat1: string | null, bat2: string | null, balls: number}
 *   | {kind: "bowler_wickets", player: string, wickets: number, runs: number}
 *   | {kind: "hat_trick" | "hat_trick_ball", player: string}
 *   | {kind: "penalty", runs: number, toBatting: boolean}
 *   | {kind: "revision", overs: number | null, target: number | null}} LineMoment
 */

/**
 * Which side a teamName() call means: the batting or the fielding side of
 * innings `innings` (its number in the log), or the side that won the match.
 * @typedef {{innings: number, role: "batting" | "fielding" | "winner"}} TeamAt
 */

/**
 * @typedef {object} CommentaryOptions
 * @property {(ref: string, role: CommentaryRole) => string | null | undefined} [nameOf]
 *   a player reference (an id, or a name the scorer typed) → what the line
 *   calls him. The only source of a person's name. Nullish or empty → the
 *   role word.
 * @property {(key: string | null | undefined, name: string | null | undefined, at?: TeamAt) => string | null | undefined} [teamName]
 *   a side's key and name as innings_start carries them → what the line calls
 *   the side. Defaults to the name. `at` says which side of which innings is
 *   meant, for a reader whose two sides share a name ("1XI" v "1XI"), where
 *   the key and the name cannot tell them apart.
 * @property {boolean} [sensitive]  say "retires hurt", and why a bowler was taken off
 *   (injured, suspended). Signed-in readers only; never a public page.
 * @property {import("./replay.mjs").FoldContext} [ctx]  the fold's context — the
 *   fixture's start and format (SCRBRD-113) — where the caller holds the
 *   fixture: the same match folds the same way for the commentary as for the
 *   scorecard beside it (a declaration match gives no free hit)
 */

// ── Words ────────────────────────────────────────────────

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** @param {number} n */
const words = (n) => (Number.isInteger(n) && n >= 0 && n < NUMBER_WORDS.length ? NUMBER_WORDS[n] : String(n));
/** @param {string} s */
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** @param {number} n  @param {string} one  @param {string} [many] */
const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);
/** @param {number} n */
const ordinal = (n) => ["first", "second", "third", "fourth", "fifth"][n - 1] ?? `${n}th`;
/** Overs as a line says them: "20", or "17.3" part-way through one.  @param {number} balls */
const oversText = (balls) => (balls % 6 === 0 ? String(balls / 6) : fmtOvers(balls));

/**
 * FNV-1a over the key: the seed for a line's choice of words. Not random —
 * the same key picks the same words on every device, every time.
 * @param {string} key
 */
function seedOf(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/**
 * @template T
 * @param {string} key  @param {string} slot  which choice in the line, so two choices in one line vary apart
 * @param {readonly T[]} options
 * @returns {T}
 */
const choose = (key, slot, options) => options[seedOf(`${key}|${slot}`) % options.length];

/**
 * Where the ball went, in words, when the scorer recorded it: a point by its
 * fielding position (positionName), a sector-era ball by its sector. Null
 * when neither was recorded.
 *
 * A stored seg is the SCREEN's sector, mirrored for a left-hander, so it is
 * read through the hand of the batter who faced the ball (sectorOf): his
 * cover drive is "through cover", not "through mid-wicket". A point's theta
 * is batter-relative already.
 * @param {{theta?: number | null, radius?: number | null, placementSource?: string | null, seg?: number | null, area?: string | null}} b
 * @param {string} [batHand]  "R" | "L", the striker's
 * @returns {string | null}
 */
function areaOf(b, batHand = "R") {
  if (b.placementSource === "point" && b.theta != null && b.radius != null) return pointWord(b.theta, b.radius);
  const s = sectorOf(b, batHand);
  if (s != null) return SECTOR_WORDS[s];
  // A public page's ball: the word the server made from the placement it
  // kept (ballAreas()), and only a word this function could have said.
  return b.theta == null && b.seg == null && typeof b.area === "string" && AREA_WORDS.has(b.area) ? b.area : null;
}

/**
 * A captured point, as a line names it: its fielding position, the keeper
 * and the slips said as a commentator says them, nothing for "at feet".
 * @param {number} theta  @param {number} radius
 * @returns {string | null}
 */
function pointWord(theta, radius) {
  const p = positionName(theta, radius);
  if (p == null || p === "at feet") return null;
  if (p === "keeper") return "the keeper";
  const slip = /^slip (\d)$/.exec(p);
  if (slip) return `${ordinal(Number(slip[1]))} slip`;
  return p;
}

/**
 * Every word areaOf() can say: the twelve sectors' and every point's, found
 * by asking pointWord() at each whole degree (a stored theta is one) in each
 * depth band. Derived, never typed, so a name added to placement.mjs is a
 * word here at once. The public projection keeps an `area` only if it is
 * one of these, and so does areaOf().
 * @type {ReadonlySet<string>}
 */
export const AREA_WORDS = Object.freeze(new Set([
  ...SECTORS.map((x) => x.label),
  // at feet (0.01), the catching ring (0.05), silly, short, the ring, the deep
  ...Array.from({ length: 360 }, (_, t) => [0.01, 0.05, 0.1, 0.2, 0.3, 0.6, 1].map((r) => pointWord(t, r))).flat(),
].filter((w) => w != null)));

/**
 * Where each ball of a log went, as its line will say it: the word
 * areaOf() gives for the ball, read through the hand of the batter the fold
 * has on strike at that ball (a sector-era seg is the screen's, mirrored for
 * a left-hander, so the word needs the fold, not just the ball). The same
 * walk as deriveCommentary()'s — the match's Edition, each innings' foldSteps
 * — so the word is the one the signed-in line says.
 *
 * The public projection (services/api/public/redact.mjs) calls this on the
 * server over the log with its placements, sends the word as `area`, and
 * drops the placement: no coordinate reaches a browser (PUBLIC_DATA L7).
 *
 * @param {LogEvent[]} events  the match's flat log, placements included
 * @param {{ctx?: import("./replay.mjs").FoldContext}} [o]  the fixture's fold context
 * @returns {Map<LogEvent, string>}  each ball with a word, by the event object
 */
export function ballAreas(events = [], { ctx = {} } = {}) {
  /** @type {Map<LogEvent, string>} */
  const out = new Map();
  const { byInnings, numbers, match, credits } = matchWalk(events, ctx);
  for (const n of numbers) {
    const evs = /** @type {LogEvent[]} */ (byInnings.get(n));
    const steps = foldSteps(evs, { carried: credits.carried.get(n) ?? 0, ctx: withMatchEdition(ctx, match.innings) });
    for (let step = steps.next(); !step.done; step = steps.next()) {
      const { ev, inn } = step.value;
      if (ev.kind !== KIND.BALL) continue;
      const entry = inn.ballLog[inn.ballLog.length - 1];
      if (!entry) continue;
      const area = areaOf(entry, batHandOf(inn, entry.strikerId ?? ev.striker ?? null));
      if (area != null) out.set(ev, area);
    }
  }
  return out;
}

/**
 * "to cover", "through cover", "over long-on" — or "straight down the ground".
 * @param {string} area  @param {"to" | "through" | "over"} prep
 */
function toArea(area, prep) {
  if (area === "straight") return "straight down the ground";
  if (prep === "through" && /deep|long|fine|third|slip|keeper|gully|short/.test(area)) return `to ${area}`;
  return `${prep} ${area}`;
}

/**
 * What he played and how the bat met it, as recorded: "driven", "pulled off
 * the top edge", "driven, and beaten", "left alone". Null when neither was.
 * @param {{shot?: string | null, contact?: string | null}} b
 * @returns {string | null}
 */
function strokeOf(b) {
  const shot = b.shot != null && Object.hasOwn(SHOT_WORDS, b.shot) ? SHOT_WORDS[b.shot] : null;
  const met = b.contact != null && Object.hasOwn(CONTACT_WORDS, b.contact) ? CONTACT_WORDS[b.contact] : null;
  if (!met || b.shot === "leave") return shot;
  if (!shot || shot === met) return met;
  return b.contact === "beat" ? `${shot}, and beaten` : `${shot} ${met}`;
}

/**
 * The shot and where it went, as recorded: "driven through cover", "pulled",
 * "to mid-wicket". Empty when the scorer recorded neither. A no-stroke shot
 * (beaten, padded away) is not sent anywhere.
 * @param {{shot?: string | null, contact?: string | null, theta?: number | null, radius?: number | null, placementSource?: string | null, seg?: number | null, area?: string | null}} b
 * @param {"to" | "through" | "over"} prep
 * @param {string} [batHand]  the striker's, for a sector-era ball (areaOf)
 */
function shotPhrase(b, prep = "to", batHand = "R") {
  const shot = strokeOf(b);
  const area = b.contact === "beat" || (shot != null && NO_STROKE.has(/** @type {string} */ (b.shot))) ? null : areaOf(b, batHand);
  return [shot, area ? toArea(area, prep) : null].filter(Boolean).join(" ");
}

// ── The walk ─────────────────────────────────────────────

/**
 * What a line needs of the fold at one point. Read off the live innings
 * straight after each event, because the next step changes it.
 * @typedef {object} Snap
 * @property {number} runs  @property {number} wickets  @property {number} balls
 * @property {boolean} freeHit
 * @property {string | null} striker  @property {string | null} nonStriker
 * @property {string | null | undefined} bowler
 * @property {number | null} target  @property {number} overs
 * @property {Map<string, {runs: number, balls: number, status: string}>} bat
 * @property {Map<string, {runs: number, balls: number, wickets: number}>} bowl
 * @property {{runs: number, balls: number, bat1: string | null, bat2: string | null}} cp
 * @property {number} changes  bowler changes during an over, so far
 * @property {string | null} keeper  the wicket-keeper (SCRBRD-126), or null: none recorded
 */

/** @param {Innings} inn  @returns {Snap} */
function snap(inn) {
  return {
    runs: inn.runs, wickets: inn.wickets, balls: inn.balls, freeHit: inn.freeHit,
    striker: inn.striker, nonStriker: inn.nonStriker, bowler: inn.bowler,
    target: inn.target, overs: inn.overs,
    bat: new Map(inn.batsmen.map((b) => [b.id, { runs: b.runs, balls: b.balls, status: b.status }])),
    bowl: new Map(inn.bowlers.map((b) => [b.id, { runs: b.runs, balls: b.balls, wickets: b.wickets }])),
    cp: { ...inn.curPartner },
    changes: inn.bowlerChanges.length,
    keeper: inn.keeper ?? null,
  };
}

/** @param {number} carried  @returns {Snap} */
const openingSnap = (carried) => ({
  runs: carried, wickets: 0, balls: 0, freeHit: false, striker: null, nonStriker: null, bowler: null,
  target: null, overs: 20, bat: new Map(), bowl: new Map(), cp: { runs: 0, balls: 0, bat1: null, bat2: null }, changes: 0,
  keeper: null,
});

/**
 * The context each innings is walked with: the caller's, with the Edition the
 * match's fold resolved (the first innings' date), so a later innings is not
 * dated by its own first event (SCRBRD-113).
 * @param {import("./replay.mjs").FoldContext} ctx  @param {(Innings | null | undefined)[]} innings
 * @returns {import("./replay.mjs").FoldContext}
 */
function withMatchEdition(ctx, innings) {
  const edition = innings.find((x) => x != null)?.lawsEdition;
  return edition == null ? ctx : { ...ctx, edition };
}

/**
 * What every walk of a match starts from: its log by innings, and the
 * match's fold — every innings' figures with the penalty runs to a fielding
 * side credited, and the result. deriveCommentary() and ballAreas() fold it
 * once more, event by event; these are what their lines say at the end.
 * @param {LogEvent[] | LogEvent[][]} events  @param {import("./replay.mjs").FoldContext} foldCtx
 */
function matchWalk(events, foldCtx) {
  const byInnings = byInningsOf(events);
  const numbers = [...byInnings.keys()];
  const flat = [...byInnings].flatMap(([i, evs]) => evs.map((e) => ((e.innings ?? 0) === i ? e : { ...e, innings: i })));
  const match = deriveMatch(flat, foldCtx);
  /** @type {Map<number, Innings>} */
  const final = new Map(numbers.map((n, j) => [n, match.innings[j]]));
  return { byInnings, numbers, match, final, credits: penaltyCredits(final) };
}

/**
 * The commentary of a match, in the order it happened.
 *
 * @param {LogEvent[] | LogEvent[][]} events  the match's log (flat, or by innings)
 * @param {CommentaryOptions} [options]
 * @returns {CommentaryItem[]}
 */
export function deriveCommentary(events = [], options = {}) {
  const { sensitive = false } = options;
  /** @param {string | null | undefined} ref  @param {CommentaryRole} role */
  const who = (ref, role) => {
    if (ref == null || ref === "") return ROLE_WORDS[role];
    const n = options.nameOf ? options.nameOf(ref, role) : null;
    return n != null && String(n).trim() !== "" ? String(n) : ROLE_WORDS[role];
  };
  /** @param {string | null | undefined} key  @param {string | null | undefined} name  @param {TeamAt} [at] */
  const side = (key, name, at) => {
    const n = options.teamName ? options.teamName(key, name, at) : name;
    return n != null && String(n).trim() !== "" ? String(n) : (name ?? key ?? "the batting side");
  };

  const foldCtx = options.ctx ?? {};
  const { byInnings, numbers, match, final, credits } = matchWalk(events, foldCtx);
  // The milestones a ball brought up are deriveFacts()'s moments (facts.mjs,
  // Recognition R1): one reading of the fold for the commentary, the pad and
  // the recognition SQL mirrors. Keyed as this walk keys an event: its
  // innings and its position in that innings' log (the same split).
  /** @type {Map<string, import("./facts.mjs").Moment[]>} */
  const momentsAt = new Map();
  for (const m of deriveFacts(events, null, { ctx: foldCtx }).moments) {
    const k = `${m.at.innings}:${m.at.index}`;
    const list = momentsAt.get(k);
    if (list) list.push(m); else momentsAt.set(k, [m]);
  }

  /** @type {CommentaryItem[]} */
  const out = [];
  // How many lines each event has given so far: its first line takes the
  // event's key, the rest the key and a count.
  /** @type {Map<string, number>} */
  const keyCount = new Map();
  // Runs added to an innings that had ended, by awards made later, so far —
  // and runs a side's next innings will open on, so far. For "now 148" and
  // "will start their innings on 5" at the moment of each award.
  /** @type {Map<number, number>} */ const addedSoFar = new Map();
  /** @type {Map<string, number>} */ const carrySoFar = new Map();

  numbers.forEach((n, j) => {
    const evs = /** @type {LogEvent[]} */ (byInnings.get(n));
    const carried = credits.carried.get(n) ?? 0;
    const steps = foldSteps(evs, { carried, ctx: withMatchEdition(foldCtx, match.innings) });
    const counted = countedAfter(evs);

    let prev = openingSnap(carried);
    let started = false;
    /** @type {BallLogEntry | null} */ let lastBall = null;
    /** @type {{over: number, wicketsAtStart: number} | null} */ let overDue = null;
    let wicketsAtOverStart = 0;
    /** The last over told as ended, in case the umpire has one more ball in it.
     *  @type {{last: {over: number, item: CommentaryItem, maidenOf: string | null, wicketsAtStart: number} | null}} */
    const toldOver = { last: null };
    /** @type {Map<string, number>} */ const maidens = new Map();
    /** @type {Map<number, string>} */ const overBowler = new Map();
    /** @type {{at: number, balls: number} | null} */ let lastAnnounce = null;
    // The last keeper line, while no ball has been bowled since it: a keeper
    // named again then replaces it (the scorer changed his mind), saying who
    // had the gloves before either.
    /** @type {{at: number, balls: number, from: string | null} | null} */ let lastKeeper = null;
    let batTeam = "";
    // SCRBRD-130 R1: the stops and resumptions already told in this innings.
    let stopsTold = 0, resumesTold = 0;

    /**
     * @param {string} baseKey  @param {number} over  @param {number} ball
     * @param {string} kind  @param {string} text
     * @param {LineMoment} [moment]  what a milestone or a penalty line is, as a fact (see CommentaryItem)
     */
    const push = (baseKey, over, ball, kind, text, moment) => {
      const k = keyCount.get(baseKey) ?? 0;
      keyCount.set(baseKey, k + 1);
      out.push({ innings: n, over, ball, kind, text: cap(text), key: k ? `${baseKey}#${k}` : baseKey, ...(moment ? { moment } : {}) });
    };
    /** Where a line with no delivery of its own goes: after the last ball. */
    const afterLast = () => (lastBall ? { over: lastBall.over, ball: lastBall.ballInOver + 1 } : { over: 0, ball: 0 });
    /** @param {Snap} s */
    const score = (s) => `${batTeam} ${s.runs}/${s.wickets}.`;

    /** @param {Snap} s  @param {Innings} inn */
    const flushOver = (s, inn) => {
      if (!overDue) return;
      const { over } = overDue;
      const logged = inn.overLog.find((o) => o.over === over);
      const balls = logged?.balls ?? [];
      // The over the umpire had one more ball to come in was told as ended:
      // it is told once, as it ended.
      const told = toldOver.last?.over === over ? toldOver.last : null;
      if (told) {
        const at = out.indexOf(told.item);
        if (at >= 0) out.splice(at, 1);
        if (told.maidenOf != null) maidens.set(told.maidenOf, (maidens.get(told.maidenOf) ?? 1) - 1);
      }
      const runs = balls.reduce((t, b) => t + (ILLEGAL.has(b.type ?? BALL_TYPE.RUN) ? 1 : 0) + (b.value ?? 0), 0);
      const wkts = s.wickets - overDue.wicketsAtStart;
      const maiden = isMaiden(balls, logged?.called === true);
      const fair = balls.filter((b) => isFairBall(b)).length;
      const counted = logged?.called && fair !== 6 ? ` (${words(fair)} ${plural(fair, "ball")}, as the umpire counted it)` : "";
      const bowlerId = overBowler.get(over) ?? null;
      if (maiden && bowlerId != null) maidens.set(bowlerId, (maidens.get(bowlerId) ?? 0) + 1);
      const key = `i${n}:o${over}`;
      const what = maiden && wkts === 0 ? "a maiden"
        : `${runs} ${plural(runs, "run")}${wkts ? `, ${words(wkts)} ${plural(wkts, "wicket")}` : ""}${maiden ? " (a wicket maiden)" : ""}`;
      const parts = [`End of over ${over + 1}${counted}: ${what}.`, score(s)];
      const atCrease = [s.striker, s.nonStriker].filter((id) => id != null)
        .map((id) => { const b = s.bat.get(/** @type {string} */ (id)); return `${who(id, "batter")} ${b?.runs ?? 0} (${b?.balls ?? 0})`; });
      if (atCrease.length) parts.push(cap(`${atCrease.join(", ")}.`));
      if (bowlerId != null) {
        const f = s.bowl.get(bowlerId);
        if (f) parts.push(`${cap(who(bowlerId, "bowler"))} ${oversText(f.balls)}-${maidens.get(bowlerId) ?? 0}-${f.runs}-${f.wickets}.`);
      }
      if (s.target != null) {
        const need = s.target - s.runs, left = s.overs * 6 - s.balls;
        if (need > 0 && left > 0) parts.push(`Need ${need} off ${left}.`);
      }
      push(told ? told.item.key : key, over, Math.max(6, fair), COMMENTARY_KIND.OVER_END, parts.join(" "));
      toldOver.last = { over, item: out[out.length - 1], maidenOf: maiden ? bowlerId : null, wicketsAtStart: overDue.wicketsAtStart };
      overDue = null;
      wicketsAtOverStart = s.wickets;
    };

    /** @type {IteratorResult<{ev: LogEvent, index: number, inn: Innings}, Innings>} */
    let step = steps.next();
    /** @type {Innings | null} */ let liveInn = null;
    while (!step.done) {
      const { ev, index, inn } = step.value;
      liveInn = inn;
      const cur = snap(inn);
      const key = ev.id != null ? `e:${ev.id}` : `i${n}:n${index}`;
      batTeam = side(inn.teamKey, inn.battingTeam, { innings: n, role: "batting" });
      const fieldTeam = side(inn.bowlingTeamKey, inn.bowlingTeam, { innings: n, role: "fielding" });
      // An over's summary waits for the next thing that happens, so a penalty
      // awarded straight after its last ball is told inside it (drinks between
      // them too). It gives the figures as they stood before that next thing.
      // One more ball in the over (Law 17.5): it has not ended after all.
      if (ev.kind === KIND.OVER_CALL && ev.call === OVER_CALL.ONE_MORE && inn.overReopened) {
        wicketsAtOverStart = overDue?.wicketsAtStart ?? toldOver.last?.wicketsAtStart ?? wicketsAtOverStart;
        overDue = null;
      } else if (ev.kind !== KIND.PENALTY && ev.kind !== KIND.DRINKS && ev.kind !== KIND.OVER_CALL && ev.kind !== KIND.BATTING_SIDE) flushOver(prev, inn);

      switch (ev.kind) {
        case KIND.INNINGS_START: {
          if (started) break;
          started = true;
          const text = cur.target != null
            ? `${batTeam} need ${cur.target} to win from ${cur.overs} overs.`
            : `${batTeam} to bat: ${cur.overs} overs.`;
          push(key, 0, 0, COMMENTARY_KIND.INNINGS_START, text);
          if (carried > 0) {
            push(key, 0, 0, COMMENTARY_KIND.PENALTY_CREDIT,
              `${batTeam} start their innings on ${carried}, from penalty runs awarded while they were fielding.`);
          }
          break;
        }

        case KIND.BATTERS: {
          const before = [prev.striker, prev.nonStriker];
          const fresh = [cur.striker, cur.nonStriker].filter((id) => id != null && !before.includes(id));
          const at = { over: Math.floor(cur.balls / 6), ball: cur.balls % 6 };
          if (fresh.length === 2 && prev.bat.size === 0) {
            push(key, at.over, at.ball, COMMENTARY_KIND.NEW_BATTER,
              `${who(cur.striker, "striker")} and ${who(cur.nonStriker, "non_striker")} open the batting for ${batTeam}.`);
            break;
          }
          for (const id of fresh) {
            const had = prev.bat.get(/** @type {string} */ (id));
            // Named only by the role, a new batter is simply that.
            // Retired out and back with the opposing captain's consent (Law
            // 25.4.3): his wicket is taken back, and the line says why.
            const text = had?.status === "out" && ev.captainConsent === true
              ? `${who(id, "batter")} resumes with the opposing captain's consent, on ${had.runs} (${had.balls}).`
              : had?.status === "retired"
              ? `${who(id, "batter")} resumes, on ${had.runs} (${had.balls}).`
              : who(id, "batter") === ROLE_WORDS.batter ? "A new batter comes in."
              : choose(key, `in:${fresh.indexOf(id)}`, [
                `${who(id, "batter")} comes in.`,
                `${who(id, "batter")} is the new batter.`,
                `${who(id, "batter")} walks out to bat.`,
              ]);
            push(key, at.over, at.ball, COMMENTARY_KIND.NEW_BATTER, text);
          }
          break;
        }

        case KIND.BOWLER: {
          if (ev.bowler == null) break;
          // Taking over during an over (SCRBRD-080): the fold records it.
          if (cur.changes > prev.changes) {
            const c = inn.bowlerChanges[inn.bowlerChanges.length - 1];
            const why = !sensitive || c.reason == null ? ""
              : c.reason === BOWLER_CHANGE_REASON.SUSPENDED ? ", suspended by the umpires"
                : c.reason === BOWLER_CHANGE_REASON.INJURY ? ", who is injured" : "";
            const pos = afterLast();
            push(key, pos.over, pos.ball, COMMENTARY_KIND.BOWLER_CHANGE,
              `${who(c.to, "bowler")} will finish the over, taking over from ${who(c.from, "bowler")}${why}.`);
            break;
          }
          const over = Math.floor(cur.balls / 6);
          // Named again before a ball was bowled: the scorer changed their
          // mind, so the earlier announcement goes and this one stands.
          if (lastAnnounce && lastAnnounce.balls === cur.balls) {
            out.splice(lastAnnounce.at, 1);
            if (lastKeeper && lastKeeper.at > lastAnnounce.at) lastKeeper.at--;
            lastAnnounce = null;
          }
          // Said when a bowler comes on: for the first time in the innings, or
          // for a new spell. A bowler carrying on from his end is not news.
          const bowled = [...overBowler.values()].includes(ev.bowler);
          const recent = overBowler.get(over - 1) === ev.bowler || overBowler.get(over - 2) === ev.bowler;
          const B = who(ev.bowler, "bowler");
          let text = null;
          if (!bowled && over === 0) text = choose(key, "open", [`${B} opens the bowling.`, `${B} to open the bowling.`]);
          else if (!bowled && over === 1 && overBowler.size === 1) text = `${B} to bowl from the other end.`;
          else if (!bowled) text = choose(key, "new", [`${B} comes into the attack.`, `${B} into the attack.`, `New bowler: ${B}.`]);
          else if (!recent) text = choose(key, "back", [`${B} is back into the attack.`, `${B} returns to the attack.`]);
          if (text) {
            lastAnnounce = { at: out.length, balls: cur.balls };
            push(key, over, 0, COMMENTARY_KIND.BOWLER, text);
          }
          break;
        }

        // The wicket-keeper (SCRBRD-126): named at the start, and each time
        // the gloves change hands. Named again before a ball, the earlier
        // line goes. A keeper the caller does not name is told only as a
        // change, never as "the keeper keeps wicket".
        case KIND.KEEPER: {
          if (cur.keeper == null) break;
          // The one who gave them up to bowl, where nobody has had them since.
          /** @type {string | null} */
          let from = prev.keeper ?? inn.glovesGiven[inn.glovesGiven.length - 1]?.id ?? null;
          if (lastKeeper && lastKeeper.balls === cur.balls) {
            out.splice(lastKeeper.at, 1);
            if (lastAnnounce && lastAnnounce.at > lastKeeper.at) lastAnnounce.at--;
            from = lastKeeper.from;
            lastKeeper = null;
          }
          if (cur.keeper === from) break;
          const K = who(cur.keeper, "keeper");
          const named = K !== ROLE_WORDS.keeper;
          const text = from == null
            ? (named ? choose(key, "keep", [`${K} keeps wicket for ${fieldTeam}.`, `${K} has the gloves for ${fieldTeam}.`]) : null)
            : named ? `${K} takes the gloves from ${who(from, "keeper")}.` : "The gloves change hands: a new wicket-keeper.";
          if (text == null) break;
          const pos = afterLast();
          lastKeeper = { at: out.length, balls: cur.balls, from };
          push(key, pos.over, pos.ball, COMMENTARY_KIND.KEEPER, text);
          break;
        }

        case KIND.BALL: {
          const entry = inn.ballLog[inn.ballLog.length - 1];
          lastBall = entry;
          lastAnnounce = null;
          lastKeeper = null;
          const bowlerId = entry.bowlerId ?? ev.bowler ?? null;
          const strikerId = entry.strikerId ?? ev.striker ?? null;
          if (bowlerId != null && !overBowler.has(entry.over)) overBowler.set(entry.over, bowlerId);
          const next = counted(index);
          const shortRun = next != null && next.kind === KIND.PENALTY && next.toBattingTeam === false
            && normalisePenaltyReason(next.reason, false) === PENALTY_REASON.SHORT_RUNNING;
          const { kind, text } = deliveryLine(ev, entry, {
            key, B: who(bowlerId, "bowler"), S: who(strikerId, "striker"), who, prev, cur, shortRun, score: score(cur),
            hand: batHandOf(inn, strikerId), keeperName: keeperOf(inn)?.name ?? null,
          });
          push(key, entry.over, entry.ballInOver + 1, kind, text);

          // Milestones this delivery brought up: the facts' moments, in the
          // order they give them (the batter's marks, then the bowler's), with
          // a partnership's between, which is the pair's and nobody's fact.
          const pos = { over: entry.over, ball: entry.ballInOver + 1 };
          const here = momentsAt.get(`${n}:${index}`) ?? [];
          for (const m of here) {
            if (m.kind !== MOMENT_KIND.BATTER_MARK) continue;
            const S = who(m.player, "batter");
            const text2 = m.mark === 50
              ? choose(key, "fifty", [`Fifty for ${S}, from ${m.balls} balls.`, `${S} reaches fifty, from ${m.balls} balls.`])
              : m.mark === 100
                ? choose(key, "hundred", [`A hundred for ${S}, from ${m.balls} balls.`, `${S} reaches a hundred, from ${m.balls} balls.`])
                : `${S} reaches ${m.mark}, from ${m.balls} balls.`;
            push(key, pos.over, pos.ball, COMMENTARY_KIND.MILESTONE, text2,
              { kind: MOMENT_KIND.BATTER_MARK, player: m.player, mark: /** @type {number} */ (m.mark), balls: /** @type {number} */ (m.balls) });
          }
          const samePair = cur.wickets === prev.wickets && cur.cp.bat1 === prev.cp.bat1 && cur.cp.bat2 === prev.cp.bat2
            && cur.cp.bat1 != null && cur.cp.bat2 != null;
          if (samePair) {
            for (const mark of [50, 100, 150, 200]) {
              if (prev.cp.runs < mark && cur.cp.runs >= mark) {
                const what = mark === 50 ? "Fifty" : mark === 100 ? "Hundred" : String(mark);
                push(key, pos.over, pos.ball, COMMENTARY_KIND.MILESTONE,
                  `${what} partnership for ${who(cur.cp.bat1, "batter")} and ${who(cur.cp.bat2, "batter")}, from ${cur.cp.balls} balls.`,
                  { kind: "partnership", mark, bat1: cur.cp.bat1, bat2: cur.cp.bat2, balls: cur.cp.balls });
              }
            }
          }
          // The bowler's fifth wicket and each after it, and the hat-trick
          // (Q8: three of his balls of the over in a row, each a wicket of his
          // that stood; a wide or a no-ball neither makes nor breaks one, as
          // SQL's bowler_hat_trick reads it): the facts', not counted here.
          for (const m of here) {
            const B = who(m.player, "bowler");
            if (m.kind === MOMENT_KIND.BOWLER_WICKETS) {
              push(key, pos.over, pos.ball, COMMENTARY_KIND.MILESTONE,
                `${cap(words(/** @type {number} */ (m.wickets)))} wickets for ${B}: ${m.wickets}/${m.runs}.`,
                { kind: MOMENT_KIND.BOWLER_WICKETS, player: m.player, wickets: /** @type {number} */ (m.wickets), runs: /** @type {number} */ (m.runs) });
            } else if (m.kind === MOMENT_KIND.HAT_TRICK) {
              push(key, pos.over, pos.ball, COMMENTARY_KIND.MILESTONE, `A hat-trick for ${B}.`, { kind: MOMENT_KIND.HAT_TRICK, player: m.player });
            } else if (m.kind === MOMENT_KIND.HAT_TRICK_BALL) {
              push(key, pos.over, pos.ball, COMMENTARY_KIND.MILESTONE, `${B} is on a hat-trick.`, { kind: MOMENT_KIND.HAT_TRICK_BALL, player: m.player });
            }
          }
          // The over is done: its summary goes out with whatever happens next.
          if ((countsInOver(ev) && cur.balls % 6 === 0) || isUmpiresBall(ev)) {
            overDue = { over: entry.over, wicketsAtStart: wicketsAtOverStart };
          }
          break;
        }

        case KIND.PENALTY: {
          const runs = ev.runs ?? 5;
          const toBat = ev.toBattingTeam !== false;
          const reason = normalisePenaltyReason(ev.reason, toBat);
          // No Law clause numbers in anything a spectator reads (Kameel, 2026-09-26: he is
          // checking them against the current Code). The words stand without the bracket.
          const why = reason ? `, for ${penaltyReasonWords(reason)}` : "";
          const pos = afterLast();
          const head = `${cap(words(runs))} penalty ${plural(runs, "run")}`;
          if (toBat) {
            push(key, pos.over, pos.ball, COMMENTARY_KIND.PENALTY, `${head} to ${batTeam}${why}. ${score(cur)}`, { kind: "penalty", runs, toBatting: true });
            break;
          }
          const parts = [`${head} to ${fieldTeam}${why}${reason === PENALTY_REASON.SHORT_RUNNING ? "; the runs are disallowed" : ""}.`];
          const sideKey = inn.bowlingTeamKey;
          if (sideKey != null) {
            const earlier = numbers.filter((k) => k < n && final.get(k)?.teamKey === sideKey).pop();
            if (earlier != null) {
              const base = /** @type {Innings} */ (final.get(earlier)).runs - (credits.added.get(earlier) ?? 0);
              const now = (addedSoFar.get(earlier) ?? 0) + runs;
              addedSoFar.set(earlier, now);
              parts.push(`They go on ${fieldTeam}'s total, now ${base + now}.`);
            } else {
              const now = (carrySoFar.get(sideKey) ?? 0) + runs;
              carrySoFar.set(sideKey, now);
              parts.push(`${fieldTeam} will start their innings on ${now}.`);
            }
          }
          if (cur.target != null && prev.target != null && cur.target !== prev.target) parts.push(`The target is now ${cur.target}.`);
          push(key, pos.over, pos.ball,
            reason === PENALTY_REASON.SHORT_RUNNING ? COMMENTARY_KIND.SHORT_RUNNING : COMMENTARY_KIND.PENALTY, parts.join(" "),
            { kind: "penalty", runs, toBatting: false });
          break;
        }

        case KIND.RETIRE: {
          const pos = afterLast();
          const id = ev.batter ?? null;
          const b = id != null ? cur.bat.get(id) : undefined;
          const X = who(id, "batter");
          const how = retirementDismissal(ev);
          if (how === DISMISSAL.TIMED_OUT) {
            push(key, pos.over, pos.ball, COMMENTARY_KIND.WICKET, `${X} is timed out. ${score(cur)}`);
          } else if (how === DISMISSAL.RETIRED_OUT) {
            push(key, pos.over, pos.ball, COMMENTARY_KIND.WICKET, `${X} retires out, on ${b?.runs ?? 0} (${b?.balls ?? 0}). ${score(cur)}`);
          } else {
            const hurt = sensitive && (ev.reason ?? "hurt") === "hurt";
            push(key, pos.over, pos.ball, COMMENTARY_KIND.RETIRE,
              `${X} ${hurt ? "retires hurt" : "retires, not out"}, on ${b?.runs ?? 0} (${b?.balls ?? 0}).`);
          }
          break;
        }

        case KIND.REVISION: {
          const pos = afterLast();
          const r = ev.reason == null ? null : REVISION_REASON_WORDS[String(ev.reason).toLowerCase()] ?? null;
          const said = ev.overs != null && ev.target != null ? `the innings is now ${ev.overs} overs, and the target ${ev.target}`
            : ev.overs != null ? `the innings is now ${ev.overs} overs`
              : ev.target != null ? `the target is now ${ev.target}` : "";
          // SCRBRD-130 R1: the umpires' par at a termination.
          const par = typeof ev.par === "number" ? `the umpires announce a par score of ${ev.par}` : "";
          const all = [said, par].filter(Boolean).join("; ");
          if (all) push(key, pos.over, pos.ball, COMMENTARY_KIND.REVISION, `Revision${r ? ` ${r}` : ""}: ${all}.`,
            { kind: "revision", overs: ev.overs ?? null, target: ev.target ?? null });
          break;
        }

        // The umpire called over before the sixth ball: its summary goes out
        // with whatever happens next, as any over's does.
        case KIND.OVER_CALL: {
          const said = inn.overCalls[inn.overCalls.length - 1];
          if (ev.call !== OVER_CALL.OVER || said?.call !== OVER_CALL.OVER || said.over !== lastBall?.over) break;
          if (overDue == null && toldOver.last?.over !== said.over) overDue = { over: said.over, wicketsAtStart: wicketsAtOverStart };
          break;
        }

        // ── SCRBRD-130 R1: a stop and a resumption, as the fold took them ──
        case KIND.PLAY_STOPPED: {
          if (inn.interruptions.length <= stopsTold || inn.stopped == null) break;
          stopsTold = inn.interruptions.length;
          const pos = afterLast();
          const what = STOP_WORDS[String(inn.stopped.reason)] ?? STOP_WORDS.other;
          push(key, pos.over, pos.ball, COMMENTARY_KIND.INTERRUPTION,
            `${what} stops play at ${fmtOvers(inn.stopped.balls)}, ${batTeam} ${inn.stopped.runs}/${inn.stopped.wickets}.`);
          break;
        }
        case KIND.PLAY_RESUMED: {
          const last = inn.interruptions[inn.interruptions.length - 1];
          if (inn.stopped != null || last == null || last.oversAtResume == null || resumesTold >= inn.interruptions.length) break;
          resumesTold = inn.interruptions.length;
          const pos = afterLast();
          push(key, pos.over, pos.ball, COMMENTARY_KIND.INTERRUPTION, last.oversAtResume !== last.oversAtStop
            ? `Play resumes: the innings is now ${last.oversAtResume} overs.` : "Play resumes.");
          break;
        }
        // ── end SCRBRD-130 R1 ──

        default: break; // innings_end is told once the innings is done, below
      }
      prev = cur;
      step = steps.next();
    }

    const done = step.value;   // the settled innings, with its carried runs
    if (liveInn) flushOver(snap(done), done);
    if (!done.complete || !started) return;
    const pos = afterLast();
    const T = side(done.teamKey, done.battingTeam, { innings: n, role: "batting" });
    const r = done.runs, w = done.wickets;
    const parts = [];
    switch (done.endReason) {
      case INNINGS_END_REASON.ALL_OUT:
        parts.push(`${T} are all out for ${r}${done.balls < done.overs * 6 ? `, in ${oversText(done.balls)} overs` : ""}.`); break;
      case INNINGS_END_REASON.OVERS:
        parts.push(`End of the innings: ${T} ${r}/${w} from ${oversText(done.balls)} overs.`); break;
      case INNINGS_END_REASON.TARGET: {
        const left = Math.max(0, done.overs * 6 - done.balls);
        parts.push(`${T} reach the target of ${done.target}, with ${left} ${plural(left, "ball")} to spare.`); break;
      }
      case INNINGS_END_REASON.DECLARED: parts.push(`${T} declare on ${r}/${w}.`); break;
      case INNINGS_END_REASON.ABANDONED: {
        // SCRBRD-130 R1: an innings terminated while play was stopped is the
        // weather's ending, read from the stop before the seal (D2).
        const ended = done.interruptions?.[done.interruptions.length - 1];
        parts.push(ended != null && ended.oversAtResume === null
          ? `${STOP_WORDS[String(ended.reason)] ?? STOP_WORDS.other} ends the innings at ${r}/${w}, after ${oversText(done.balls)} overs.`
          : `The innings is abandoned at ${r}/${w}, after ${oversText(done.balls)} overs.`);
        break;
      }
      default: parts.push(`End of the innings: ${T} ${r}/${w}.`);
    }
    if (j === 0 && numbers.length === 1) {
      parts.push(`${side(done.bowlingTeamKey, done.bowlingTeam, { innings: n, role: "fielding" })} need ${r + 1} to win.`);
    }
    if (j === 1 && match.result) {
      const res = match.result;
      // SCRBRD-130 R1: "(DLS)" or "(revised target)" where the chase's target
      // was revised; a terminated chase with no par is no result, not a tie.
      const rain = revisedTargetSuffix(res.revisedTarget);
      if (res.outcome === "no_result") parts.push("No result.");
      else if (res.winner == null) parts.push(`The match is tied${rain}.`);
      else {
        const inns = [...final.values()].find((x) => x.battingTeam === res.winner);
        parts.push(`${side(inns?.teamKey, res.winner, { innings: n, role: "winner" })} win by ${res.margin}${rain}.`);
      }
    }
    push(`i${n}:end`, pos.over, pos.ball, COMMENTARY_KIND.INNINGS_END, parts.join(" "));
  });
  return out;
}

/** @type {Readonly<Record<string, string>>}  SCRBRD-130 R1: what stopped play, to begin a line */
const STOP_WORDS = Object.freeze({ rain: "Rain", bad_light: "Bad light", wet_ground: "A wet ground", other: "An interruption" });

/** @type {Readonly<Record<string, string>>}  the revision sheet's reasons (sheets.jsx RevisionSheet) */
const REVISION_REASON_WORDS = Object.freeze({
  rain: "for rain", "bad light": "for bad light", bad_light: "for bad light",
  "late start": "after a late start", late_start: "after a late start",
  "ground unfit": "with the ground unfit", ground_unfit: "with the ground unfit",
});

/**
 * The next event that counts after `index` — the fold's filter (a void and
 * whatever it undoes do not), and past drinks, which changes nothing — or null.
 * @param {LogEvent[]} evs
 * @returns {(index: number) => LogEvent | null}
 */
function countedAfter(evs) {
  const steps = standing(evs);
  return (index) => steps.find((s) => s.index > index && s.ev.kind !== KIND.DRINKS)?.ev ?? null;
}

/**
 * @typedef {object} LineContext
 * @property {string} key  @property {string} B  @property {string} S
 * @property {(ref: string | null | undefined, role: CommentaryRole) => string} who
 * @property {Snap} prev  @property {Snap} cur
 * @property {boolean} shortRun  the next event disallows this ball's runs (Law 18.5)
 * @property {string} score  "Hilton 43/3." after the ball
 * @property {"R" | "L"} hand  the striker's (batHandOf): which way a sector-era ball's seg reads
 * @property {string | null} keeperName  the wicket-keeper's name as the fold has it (SCRBRD-126), or null
 */

/**
 * The line for one delivery, and its kind.
 * @param {import("./events.mjs").Loose<import("./events.mjs").BallEvent>} ev  a ball
 * @param {BallLogEntry} entry  the fold's log entry for it
 * @param {LineContext} c
 * @returns {{kind: string, text: string}}
 */
function deliveryLine(ev, entry, c) {
  const { key, B, S, who, prev, cur, score, hand } = c;
  const type = ev.type ?? BALL_TYPE.RUN;
  const v = ev.value ?? 0;
  const lead = `${prev.freeHit ? "Free hit: " : ""}${B} to ${S}`;
  // The fold's own answer, after the ball: a no-ball gives a free hit only
  // where the match's format does (SCRBRD-113).
  const free = type === BALL_TYPE.NO_BALL && cur.freeHit ? " Free hit to come." : "";
  const sa = shotPhrase(entry, "to", hand);
  /** @param {string} body */
  const line = (body) => `${lead}, ${body}`;
  /** @param {string[]} parts */
  const join = (...parts) => parts.filter(Boolean).join(", ");

  if (c.shortRun) {
    return { kind: COMMENTARY_KIND.BALL,
      text: `${line(join(sa, "they run, but the umpire calls deliberate short running and no runs count"))}.${free}` };
  }

  // A wicket on a wide or a no-ball (Law 22.9, 21.17) is told as a wicket,
  // the extra first: "wide, and out, stumped".
  const offExtra = type === BALL_TYPE.WIDE ? "wide, " : type === BALL_TYPE.NO_BALL ? "no-ball, " : "";
  switch (isWicketBall(ev) ? BALL_TYPE.WICKET : type) {
    case BALL_TYPE.WIDE: {
      const body = v === 0 ? choose(key, "wd", ["wide", "a wide", "that's a wide"])
        : `wide, and ${words(v)} more: ${v + 1} wides`;
      return { kind: COMMENTARY_KIND.BALL, text: `${line(body)}.` };
    }
    case BALL_TYPE.NO_BALL: {
      if (ev.nbRuns === NB_RUNS.BYES || ev.nbRuns === NB_RUNS.LEG_BYES) {
        const what = ev.nbRuns === NB_RUNS.BYES ? plural(v, "bye") : plural(v, "leg bye");
        return { kind: COMMENTARY_KIND.BALL, text: `${line(`no-ball, and ${words(v)} ${what} off it`)}.${free}` };
      }
      // Off the bat, a four or a six only when it was the boundary (F7).
      const bnd = boundaryHit(ev);
      const off = runsOffBat(ev);
      const body = off === 0 ? "no-ball"
        : bnd != null && sa ? `no-ball, ${shotPhrase(entry, bnd === 6 ? "over" : "through", hand)} for ${words(bnd)}`
          : bnd != null ? `no-ball, and ${words(bnd)} off the bat`
            : `no-ball, ${sa ? `${sa}, ` : ""}and they run ${words(off)}`;
      return { kind: bnd === 6 ? COMMENTARY_KIND.SIX : bnd === 4 ? COMMENTARY_KIND.FOUR : COMMENTARY_KIND.BALL, text: `${line(body)}.${free}` };
    }
    case BALL_TYPE.BYE:
    case BALL_TYPE.LEG_BYE: {
      const one = type === BALL_TYPE.BYE ? "bye" : "leg bye";
      const shot = strokeOf(ev) ?? "";
      const body = v === 0 ? "no run" : `${words(v)} ${plural(v, one)}`;
      return { kind: COMMENTARY_KIND.BALL, text: `${line(join(shot, body))}.` };
    }
    case BALL_TYPE.WICKET: {
      const mode = normaliseDismissal(ev.dismissal);
      const outId = ev.dismissed ?? entry.strikerId ?? null;
      // The keeper at the ball (SCRBRD-126): a catch credited to him is
      // caught behind, and a stumping with no fielder named is his.
      const byKeeper = isKeeperRef(entry.keeperId, c.keeperName, ev.fielder);
      // Nobody stumps off his own bowling: one that names the bowler names nobody.
      const named = mode === DISMISSAL.STUMPED && (ev.fielder === entry.bowlerId || (ev.fielder != null && who(ev.fielder, "keeper") === B)) ? null : ev.fielder;
      const fielderRef = named || (mode === DISMISSAL.STUMPED ? entry.keeperId ?? null : null);
      const F = fielderRef ? who(fielderRef, mode === DISMISSAL.STUMPED || byKeeper ? "keeper" : "fielder") : null;
      const area = areaOf(entry, hand);
      /** @type {string} */
      let method;
      switch (mode) {
        case DISMISSAL.BOWLED: method = ev.shot === "leave" ? "bowled, leaving it" : ev.shot === "missed" || ev.contact === "beat" ? "beaten and bowled" : "bowled"; break;
        case DISMISSAL.LBW: method = "lbw"; break;
        case DISMISSAL.CAUGHT: {
          const shot = ev.shot != null && Object.hasOwn(SHOT_WORDS, ev.shot) && !NO_STROKE.has(ev.shot) && ev.contact !== "beat" ? strokeOf(ev) : null;
          const where = area == null ? "" : area === "the keeper" ? (F ? "" : " by the keeper") : ` at ${area}`;
          // The catcher named as the bowler is named: caught and bowled. A
          // role word never matches ("a fielder", "the bowler"), so a public
          // line does not claim it.
          method = F != null && F === B ? `${shot ? `${shot} and ` : ""}caught and bowled`
            : byKeeper ? `${shot ? `${shot} and ` : ""}caught behind${F && F !== ROLE_WORDS.keeper ? ` by ${F}` : ""}`
            : `${shot ? `${shot} and ` : ""}caught${F ? ` by ${F}` : ""}${where}`;
          break;
        }
        case DISMISSAL.STUMPED: method = `stumped${F ? ` by ${F}` : ""}`; break;
        case DISMISSAL.HIT_WICKET: method = "hit wicket"; break;
        case DISMISSAL.HANDLED_BALL: method = "handled the ball"; break;
        case DISMISSAL.OBSTRUCTING_FIELD: method = "obstructing the field"; break;
        case DISMISSAL.HIT_TWICE: method = "hit the ball twice"; break;
        case DISMISSAL.RUN_OUT: {
          const D = who(outId, outId === entry.strikerId ? "striker" : "non_striker");
          const end = ev.outAt === RUN_OUT_END.BOWLER ? " at the bowler's end" : ev.outAt === RUN_OUT_END.STRIKER ? " at the striker's end" : "";
          method = `${v ? `they complete ${words(v)}, and ` : ""}${D} is run out${end}${F ? ` (${F})` : ""}`;
          break;
        }
        default: method = "out";
      }
      if (entry.freeHitSaved) {
        return { kind: COMMENTARY_KIND.BALL, text: `${line(`${offExtra}${method}, but it's a free hit: not out`)}.${free}` };
      }
      const D = who(outId, "batter");
      const f = outId != null ? cur.bat.get(outId) : undefined;
      const r = f?.runs ?? 0, b = f?.balls ?? 0;
      const gone = r === 0
        ? `${cap(D)} is out for a duck, from ${b} ${plural(b, "ball")}.`
        : choose(key, "gone", [`${cap(D)} goes for ${r} from ${b} ${plural(b, "ball")}.`, `${cap(D)} is out for ${r}, from ${b} ${plural(b, "ball")}.`]);
      const leadWord = choose(key, "out", ["out", "and that's out"]);
      const body = mode === DISMISSAL.RUN_OUT ? `${offExtra}${leadWord}: ${method}` : `${offExtra}${leadWord}, ${method}`;
      return { kind: COMMENTARY_KIND.WICKET, text: `${line(body)}. ${gone} ${score}${free}` };
    }
    default: {
      // A boundary (F7). Four or six that did not reach the rope — all run,
      // or with overthrows — is told as the runs they are.
      if (boundaryHit(ev) != null) {
        const p = shotPhrase(entry, v === 6 ? "over" : "through", hand);
        // With the shot or the place, the stroke first: "driven through cover
        // for four" (Kameel, 2026-10-01), as a no-ball struck for four reads.
        const word = p ? `${p} for ${words(v)}`
          : v === 6 ? choose(key, "six", ["six", "six runs", "that's six"]) : choose(key, "four", ["four", "four runs", "that's four"]);
        return { kind: v === 6 ? COMMENTARY_KIND.SIX : COMMENTARY_KIND.FOUR, text: `${line(word)}.` };
      }
      // A ball he hit somewhere is not a dot ball (Kameel, 27 Dec 2026).
      const runs = v === 0 ? (hitForNone(ev) || areaOf(entry, hand) != null ? "no run" : choose(key, "dot", ["no run", "dot ball"]))
        : v === 1 ? choose(key, "one", ["one run", "a single", "they take one"])
          : v === 2 ? choose(key, "two", ["two runs", "they come back for two"])
            : v === 3 ? choose(key, "three", ["three runs", "they run three"])
              : ev.boundary === false ? `${words(v)} runs, not to the boundary`
                : `${words(v)} runs`;
      return { kind: COMMENTARY_KIND.BALL, text: `${line(join(sa, runs))}.` };
    }
  }
}
