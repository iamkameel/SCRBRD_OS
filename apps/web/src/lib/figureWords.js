/**
 * FIGURES IN THE READER'S VOICE (redesign slice 18; docs/redesign/DESIGN_DIRECTION_SLICES.md §3).
 *
 * A figure on a card or a Home is a sentence the reader would say, with the
 * count behind it. Under thirty balls there is no rate. One pure module holds
 * the sentences, on top of the floor lib/compare.js already keeps; the family
 * cards and the child file, the pupil's passport, the coach's cards and the
 * match list rows draw what it returns and word nothing of their own.
 *
 *   reader                  batting                         bowling
 *   the pupil, of himself   "You made 17 off 12, run out"   "You took 2 for 21 in 4 overs"
 *   a parent, of her child  "He made 17 off 12, run out"    "He took 2 for 21 in 4 overs"
 *   a coach, on a card      "T Bekker 17 off 12, run out"   "T Bekker 2 for 21 (4)"
 *
 * A scorecard table keeps scorebook form ("17 (12)", "4–0–21–2"): that is
 * cricket's own notation, and its layout is not this module's.
 *
 * The rules gathered here, each decided before (§3):
 *   - THE FLOOR (experience Q12): an average, strike rate or economy only from
 *     COMPARE_FLOOR legal balls; under it "8 balls: a guide, not a figure".
 *     The count is always given.
 *   - THE DENOMINATOR TRAVELS WITH THE RATE: "Average 31.20 · from 14 innings, 212 balls".
 *   - NAMES SPELLED on a family's screen: "Average", "Strike rate", "Economy".
 *   - MISSING IS NOT ZERO: a figure that could not be read is "—" with its
 *     reason; a scorebook innings says "balls not recorded".
 *   - PROVISIONAL IS SAID beside a figure from a result not yet official (Q2).
 *   - CORRECTED IS SAID ONCE, beside the innings line that moved (experience C14).
 *   - A TEAM-MATE'S FAILURE IS NOT A HIGHLIGHT on a family's screen (Q11,
 *     experience Q10): a pupil's or parent's screen keeps lines about nobody
 *     or about him.
 *   - OVERS ARE 14.2, rates to two places.
 *   - "HIS" for every child (slice 17).
 *
 * NOTHING HERE DECIDES WHAT ANYBODY MAY READ. Every row it words has already
 * been returned by the server under the reader's own policy; this only says it.
 *
 * Pure: proved under plain node (apps/web/test/figureWords.test.mjs).
 */
import { careerAverage, childRate } from "./compare.js";

/** @typedef {"self" | "family" | "coach"} Voice  the pupil of himself, a parent of her child, a coach on a card */

/** Overs as cricket writes them: 24 balls → "4", 26 → "4.2". @param {number} balls */
export const oversWords = (balls) => (balls % 6 === 0 ? String(balls / 6) : `${Math.floor(balls / 6)}.${balls % 6}`);

/** A rate to two places (§3: "Rates to two places"). @param {number | string} v */
const twoPlaces = (v) => Number(v).toFixed(2);

/**
 * How a batter was out, as one word or two and NO NAME. The fold's dismissal
 * line ("c Bekker b Naidoo") names two other children, and a line on a
 * family's Home names none (§3.1): the method is the family's, the names are
 * the scorecard's (P4).
 * @param {string | null | undefined} dismissal
 */
export function howOutWord(dismissal) {
  const d = String(dismissal ?? "").trim().toLowerCase();
  if (!d) return "out";
  if (d.startsWith("retired hurt")) return "retired hurt";
  // Retired out is a dismissal; any other retirement says no more than
  // "retired". A reader outside the boy's school reads the reason masked
  // ("retired not out", db/118), and that is never a dismissal.
  if (/^retired\s+out\b/.test(d)) return "retired out";
  if (d.startsWith("retired")) return "retired";
  if (d.startsWith("run out")) return "run out";
  if (/^c(\s*&\s*|\s+and\s+)b\b/.test(d)) return "caught and bowled";
  if (d.startsWith("c ") || d.startsWith("caught")) return "caught";
  if (d.startsWith("lbw")) return "lbw";
  if (d.startsWith("st ") || d.startsWith("stumped")) return "stumped";
  if (d.startsWith("hit wicket")) return "hit wicket";
  if (d.startsWith("b ") || d.startsWith("bowled")) return "bowled";
  if (d.startsWith("obstruct")) return "obstructing the field";
  if (d.startsWith("hit the ball twice") || d.startsWith("hit twice")) return "hit the ball twice";
  if (d.startsWith("timed out")) return "timed out";
  return "out";
}

/**
 * The batting figure a coach's card draws beside a name: "17 off 12", or
 * "17 (balls not recorded)" for a scorebook innings (never 0 balls).
 * @param {number | null | undefined} runs  @param {number | null | undefined} balls
 */
export const battingFigure = (runs, balls) => (balls == null ? `${Number(runs ?? 0)} (balls not recorded)` : `${Number(runs ?? 0)} off ${balls}`);

/**
 * The bowling figure a coach's card draws beside a name: "2 for 21 (4)", the
 * overs in brackets with no "ov" (§3: overs are 14.2), or "2 for 21 (balls not
 * recorded)".
 * @param {number | null | undefined} wickets  @param {number | null | undefined} runs  @param {number | null | undefined} balls
 */
export const bowlingFigure = (wickets, runs, balls) => {
  const fig = `${Number(wickets ?? 0)} for ${Number(runs ?? 0)}`;
  return balls == null ? `${fig} (balls not recorded)` : `${fig} (${oversWords(Number(balls))})`;
};

/** Who the sentence is about, as the reader says it. @param {Voice} voice @param {string | null} [name] */
const subject = (voice, name) => (voice === "self" ? "You" : voice === "family" ? "He" : String(name ?? "").trim());

/**
 * One batting innings in the reader's voice.
 *   self    "You made 17 off 12, run out"
 *   family  "He made 17 off 12, run out"
 *   coach   "T Bekker 17 off 12, run out"
 * Not out is said in the dismissal's place ("…, not out"); a scorebook
 * innings with no balls column says "balls not recorded", never 0 balls; a
 * boy in the side who did not bat "did not bat".
 * @param {{runs?: number | null, balls?: number | null, status?: string | null, dismissal?: string | null}} b
 *   status: "out" | "retired" | "batting" | "not_out" | "dnb"
 * @param {Voice} voice  @param {string | null} [name]  the coach's form names the boy
 */
export function battingLine(b, voice, name = null) {
  return `${subject(voice, name)} ${battingRest(b, voice)}`;
}

/** The batting line after its subject: "made 17 off 12, run out" (the coach's: "17 off 12, run out"). */
function battingRest(/** @type {any} */ b, /** @type {Voice} */ voice) {
  if (b.status === "dnb") return "did not bat";
  const figure = battingFigure(b.runs, b.balls);
  const how = b.status === "out" ? howOutWord(b.dismissal)
    // A retirement says its reason only where the scorecard recorded one; with none it is "retired", never a guess.
    : b.status === "retired" ? (String(b.dismissal ?? "").trim() ? howOutWord(b.dismissal) : "retired")
    : "not out";
  return voice === "coach" ? `${figure}, ${how}` : `made ${figure}, ${how}`;
}

/**
 * One bowling spell in the reader's voice.
 *   self    "You took 2 for 21 in 4 overs"
 *   family  "He took 2 for 21 in 4 overs"
 *   coach   "T Bekker 2 for 21 (4)"
 * A spell whose balls the scorebook did not record says so.
 * @param {{wickets?: number | null, runs?: number | null, balls?: number | null}} w
 * @param {Voice} voice  @param {string | null} [name]
 */
export function bowlingLine(w, voice, name = null) {
  return `${subject(voice, name)} ${bowlingRest(w, voice)}`;
}

/** The bowling line after its subject: "took 2 for 21 in 4 overs" (the coach's: "2 for 21 (4)"). */
function bowlingRest(/** @type {any} */ w, /** @type {Voice} */ voice) {
  if (voice === "coach") return bowlingFigure(w.wickets, w.runs, w.balls);
  const fig = `${Number(w.wickets ?? 0)} for ${Number(w.runs ?? 0)}`;
  if (w.balls == null) return `took ${fig} (balls not recorded)`;
  const ov = oversWords(Number(w.balls));
  return `took ${fig} in ${ov} ${ov === "1" ? "over" : "overs"}`;
}

/**
 * A family's screen keeps lines about nobody or about him (Q11; experience
 * Q10): a line naming any other boy is dropped. Staff keep every line.
 * @template {{about?: (string | null)[] | null}} L
 * @param {L[]} lines  each with `about`: the ids of the boys it names (none: about nobody)
 * @param {{staff: boolean, ids?: readonly string[] | null}} reader  ids: the boys the family screen is for
 */
export function forReader(lines, reader) {
  if (reader.staff) return [...(lines ?? [])];
  const mine = new Set(reader.ids ?? []);
  return (lines ?? []).filter((l) => (l.about ?? []).every((id) => id != null && mine.has(id)));
}

/**
 * His lines in one match, from the fold, in the reader's voice: each innings
 * he batted in, then each he bowled in, as one sentence with its subject said
 * once ("He made 12 off 15, retired hurt, and took 2 for 21 in 4 overs"). Null when he
 * neither batted nor bowled. Words about him only: the dismissal is a method,
 * never a name, and the line passes forReader() for the screen it is on.
 *
 *   `movedAt`      per innings (the fold's order), when a correction last moved it, or null:
 *                  "(corrected 18:42)" beside the line from that innings, once (C14)
 *   `provisional`  the result is not yet official: "provisional" beside it, once (Q2)
 *   `clock`        how a correction's time is said (lib/corrections.js clockWords)
 *
 * @param {any[] | null | undefined} innings  deriveMatch()'s
 * @param {string | null | undefined} playerId
 * @param {{voice: Voice, name?: string | null, movedAt?: (number | null)[] | null, provisional?: boolean,
 *          clock?: (ms: number) => string}} o
 */
export function matchLine(innings, playerId, { voice, name = null, movedAt = null, provisional = false, clock = String }) {
  if (!playerId) return null;
  /** @type {{text: string, rest: string, about: string[]}[]} */
  const parts = [];
  const mark = (/** @type {number} */ i) => (movedAt?.[i] != null ? ` (corrected ${clock(/** @type {number} */ (movedAt[i]))})` : "");
  (innings ?? []).forEach((inn, i) => {
    const b = inn?.batsmen?.find((/** @type {any} */ x) => x.id === playerId);
    // At the crease in an innings still being played counts, at 0 off 0 too: he is in.
    if (b && (b.balls > 0 || b.runs > 0 || b.status === "out" || b.status === "retired"
              || (!inn.complete && (inn.striker === playerId || inn.nonStriker === playerId)))) {
      parts.push({ text: battingLine(b, voice, name) + mark(i), rest: battingRest(b, voice) + mark(i), about: [playerId] });
    }
  });
  (innings ?? []).forEach((inn, i) => {
    const w = inn?.bowlers?.find((/** @type {any} */ x) => x.id === playerId);
    if (w && w.balls > 0) parts.push({ text: bowlingLine(w, voice, name) + mark(i), rest: bowlingRest(w, voice) + mark(i), about: [playerId] });
  });
  const kept = forReader(parts, { staff: voice === "coach", ids: [playerId] });
  if (!kept.length) return null;
  // One sentence, its subject said once: "He made 12 off 15, retired hurt, and took 2 for 21 in 4 overs".
  const said = kept.length === 1 ? kept[0].text
    : `${kept.slice(0, -1).map((p, k) => (k === 0 ? p.text : p.rest)).join(", ")}, and ${kept[kept.length - 1].rest}`;
  return said + (provisional ? " · provisional" : "");
}

/** The rates a child's card or passport draws, each with its name spelled (the copy pass). */
const RATE_LABEL = Object.freeze({ avg: "Average", sr: "Strike rate", econ: "Economy", bowlAvg: "Bowling average" });

/**
 * A child's rate in words, with what it rests on (§3: the floor everywhere;
 * the denominator travels with the rate; names spelled; rates to two places).
 *   drawn         "Average 31.20 · from 14 innings, 212 balls", "Strike rate 120.50 · from 212 balls",
 *                 "Economy 5.25 · from 96 balls"
 *   under 30      "Average (8 balls: a guide, not a figure)"
 *   scorebook     "Average 34.00 · 1 inns, 1 out · balls not recorded" (decided 16 Nov, as compare.js says it)
 *   none to draw  "Average — (not out yet)": missing is not zero, and says why
 * `text` is the figure or what stands in its place, for a board that draws
 * the label itself, and `why` the reason beside a "—"; `held` says the floor
 * withheld it.
 * @param {"avg" | "sr" | "econ" | "bowlAvg"} kind
 * @param {Record<string, any>} row  a career or season row (lib/live.js asCareer)
 * @returns {{label: string, text: string, why: string | null, from: string | null, held: boolean, words: string}}
 */
export function rateWords(kind, row) {
  const label = RATE_LABEL[kind];
  const bowling = kind === "econ" || kind === "bowlAvg";
  const r = kind === "avg" ? careerAverage(row) : childRate(row?.[kind], bowling ? row?.ballsBowled : row?.ballsFaced);
  if (r.held) return { label, text: r.text, why: null, from: null, held: true, words: `${label} (${r.text})` };
  if (/balls not recorded/.test(r.text)) return { label, text: r.text, why: null, from: null, held: false, words: `${label} ${r.text}` };
  if (r.text === "—") {
    const why = kind === "avg" && Number(row?.dismissals ?? 0) === 0 ? "not out yet"
      : kind === "bowlAvg" && Number(row?.wkts ?? 0) === 0 ? "no wicket yet"
      : "could not be worked out";
    return { label, text: "—", why, from: null, held: false, words: `${label} — (${why})` };
  }
  const from = kind === "avg" ? `from ${Number(row?.innings ?? 0)} innings, ${r.count}` : `from ${r.count}`;
  return { label, text: twoPlaces(r.text), why: null, from, held: false, words: `${label} ${twoPlaces(r.text)} · ${from}` };
}

/** The balls a rate starts from, said once where the figures are explained (Kameel, 30 Dec 2026: "a guide, not a figure" is a sentence in a number's place). */
export const RATES_START = "An average, a strike rate and an economy start from 30 balls, faced for batting and bowled for bowling; until then the count stands in their place.";
/**
 * What stands in a figure's place on a board: the rate, or under the floor a count that is true, with its own name. The
 * economy gives way to his overs, the average to the times he was out, the strike rate to the balls he faced, the bowling
 * average to the runs he gave away. Balls a scorebook did not keep are no count, and are said as they were.
 * @param {"avg" | "sr" | "econ" | "bowlAvg"} kind  @param {Record<string, any>} row
 * @returns {{ label: string, text: string, words: boolean, count: boolean, none: boolean }}  `words`: a reason, not a figure. `count`: a count in the rate's place. `none`: not a ball for it to rest on, so nothing to draw
 */
export function rateOrCount(kind, row) {
  const r = rateWords(kind, row), balls = Number((kind === "econ" || kind === "bowlAvg" ? row?.ballsBowled : row?.ballsFaced) ?? 0);
  if (!r.held || /not recorded/.test(r.text)) return { label: r.label, text: r.why ?? r.text, words: !!r.why || /not recorded/.test(r.text), count: false, none: false };
  const [label, text] = kind === "econ" ? [balls === 6 ? "Over" : "Overs", oversWords(balls)] : kind === "avg" ? [Number(row?.dismissals ?? 0) === 1 ? "Time out" : "Times out", String(Number(row?.dismissals ?? 0))]
    : kind === "sr" ? [balls === 1 ? "Ball faced" : "Balls faced", String(balls)] : [Number(row?.runsConceded ?? 0) === 1 ? "Run conceded" : "Runs conceded", String(Number(row?.runsConceded ?? 0))];
  return { label, text, words: false, count: true, none: balls === 0 };
}

/** A rate's words inside a sentence: "average 23.00 · …" (Kameel, 9 Dec, as he wrote the season line). @param {string} w */
const inSentence = (w) => w.charAt(0).toLowerCase() + w.slice(1);

/** "1 run", "46 runs", "1 wicket": a count and its noun. ("Innings" is its own plural.) @param {number} n @param {string} one */
const counted = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * His season in the reader's voice (Kameel, 9 Dec 2026: "Yes, voice it"), the count behind the rate and the
 * floor kept, the innings said once:
 *   this season, family  bat "He has made 46 runs in 2 innings · average 23.00 · from 40 balls"
 *                        bowl "He has taken 2 wickets"
 *   this season, self    "You have made …", "You have taken …"
 *   a past season        "He made …", "You took …": it is finished
 * Under thirty balls the average is the count and the floor's words: "· average (8 balls: a guide, not a figure)".
 * `plain` (My profile): under thirty balls the sentence leaves the rate out, and `econ` is null.
 * A scorebook average keeps its decided words ("· average 34.00 · 1 inns, 1 out · balls not recorded").
 * Null for a part he has nothing in. The coach's cards keep their own form (§3's coach column).
 * @param {Record<string, any> | null | undefined} row  a season row (lib/live.js asCareer)  @param {"self" | "family"} voice
 * @returns {{bat: string | null, bowl: string | null, econ: string | null}}  econ: the economy's words, for a screen that draws it
 */
export function seasonLine(row, voice, { plain = false } = {}) {
  const who = voice === "self" ? "You" : "He";
  const now = !!row?.currentSeason;
  const [made, took] = now ? [voice === "self" ? "have made" : "has made", voice === "self" ? "have taken" : "has taken"] : ["made", "took"];
  const innings = Number(row?.innings ?? 0), wkts = Number(row?.wkts ?? 0);
  let bat = null;
  if (innings > 0) {
    const avg = rateWords("avg", /** @type {any} */ (row));
    // The innings are said in the sentence, so the rate carries its balls alone (said once).
    const rate = avg.from ? `average ${avg.text} · from ${avg.from.replace(/^from \d+ innings, /, "")}` : inSentence(avg.words);
    bat = `${who} ${made} ${counted(Number(row?.runs ?? 0), "run")} in ${innings} innings${plain && avg.held ? "" : ` · ${rate}`}`;
  }
  const bowled = Number(row?.ballsBowled ?? 0) > 0;
  const bowl = bowled ? `${who} ${took} ${counted(wkts, "wicket")}` : null;
  const e = bowled ? rateWords("econ", /** @type {any} */ (row)) : null, econ = !e || (plain && e.held) ? null : inSentence(e.words);
  return { bat, bowl, econ };
}

/**
 * The states of a card of his figures (§3): no innings yet, a read that
 * failed. (Offline's "As of Sat 5 Dec, 14:32" needs the last read kept on the
 * device, which nothing does yet; it is not drawn here.)
 * @param {Voice} voice
 */
export function figureStates(voice) {
  return {
    none: "No innings yet this season",
    failed: voice === "self" ? "Your figures did not load" : "His figures did not load",
  };
}
