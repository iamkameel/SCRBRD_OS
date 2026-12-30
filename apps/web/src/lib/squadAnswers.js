/**
 * SQUAD: ANSWERS FIRST, THE PLAIN PARTS (redesign slice 20,
 * docs/redesign/DESIGN_DIRECTION_SLICES.md §5).
 *
 * The squad page opens on Saturday's answers, then the boys. This module
 * decides what the lead block SAYS, which button it offers, how the boys are
 * grouped, how a boy's role is said in words and which one figure stands
 * beside his name. views/squadParts.jsx draws it.
 *
 *   - THE COUNT TO CHASE IS THE QUEUE'S (slice 11, call 2; Kameel 25 Nov: "he
 *     chases everyone asked who hasn't answered"; "both say the same number").
 *     It comes from lib/cockpit.js unanswered(), the one set the queue's S7
 *     row and the match-day card's foot count, applied to the availability
 *     read's rows. Both reads carry the same effective status
 *     (availability_effective(), db/65) for the same boys (the fixture's
 *     school and team), so the two screens cannot say different numbers. A boy
 *     asked again because the fixture moved is said as "asked again", as the
 *     card's foot says him, and is not in the number to chase.
 *   - THE GROUPS: not answered first, then asked again, then out, then
 *     doubtful, then in. Within a group, by name. A boy keeps the group he was
 *     first read in while the list is open (slice 9: a tap never moves a row),
 *     so `frozen` is passed in by the screen. Within a group, by surname.
 *   - THE ROLE IN WORDS: "Right-arm fast", "Left-hand bat", "Wicketkeeper",
 *     never "RHB · RAF".
 *   - ONE FIGURE in his role's voice, with the floor (slice 18,
 *     lib/figureWords.js): a batter's average with what it rests on, a
 *     bowler's wickets with his economy. Under thirty balls the rate is "a
 *     guide, not a figure". A career read that failed is "—" here; the reason
 *     is said once above the list, not on every row.
 *
 * NOTHING HERE DECIDES WHAT ANYBODY MAY READ: every row was returned by the
 * server under the reader's own policy. Pure: proved under plain node
 * (apps/web/test/squad-answers.test.mjs).
 */
import { SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";
import { unanswered } from "./cockpit.js";
import { figureStates, rateWords } from "./figureWords.js";

/** The groups, in the order the list draws them. @type {ReadonlyArray<{key: GroupKey, heading: string}>} */
export const ANSWER_GROUPS = Object.freeze([
  Object.freeze({ key: "none", heading: "Not answered" }),
  Object.freeze({ key: "again", heading: "Asked again" }),
  Object.freeze({ key: "out", heading: "Out" }),
  Object.freeze({ key: "doubtful", heading: "Doubtful" }),
  Object.freeze({ key: "in", heading: "In" }),
]);

/** @typedef {"none" | "again" | "out" | "doubtful" | "in"} GroupKey */

/**
 * A boy of the roster whom the fixture's read does not list (he joined the side
 * after it was read, say): not counted in the lead, so not drawn among the
 * not answered either, but in a group of his own, said as what it is.
 */
export const UNLISTED_GROUP = Object.freeze({ key: "unlisted", heading: "Not on this fixture's list" });

/**
 * The group one effective status falls in: null (nobody answered) and
 * anything unknown are "not answered"; "needs_reconfirming" is "asked again".
 * @param {string | null | undefined} status  @returns {GroupKey}
 */
export function groupOf(status) {
  return status === "available" ? "in"
    : status === "unavailable" ? "out"
    : status === "doubtful" ? "doubtful"
    : status === "needs_reconfirming" ? "again"
    : "none";
}

/**
 * The availability read's rows as the readiness read's shape, for the one set
 * the queue counts (cockpit.js unanswered reads `team` and `declaredStatus`).
 * @param {any[] | null | undefined} rows  the `availability` read, adapted (lib/live.js asAvailability)
 */
export const asAsked = (rows) => (rows ?? []).map((r) => ({ playerId: r.playerId, team: r.team ?? null, declaredStatus: r.status ?? null }));

/**
 * The lead's counts for one fixture: in, out, doubtful, asked again, and the
 * number to chase, which is unanswered()'s, the queue's.
 * @param {any[] | null | undefined} rows  the `availability` read, adapted
 * @param {string | null} team  our side's team code; null takes every row (as unanswered does)
 * @returns {{in: number, out: number, doubtful: number, again: number, none: number}}
 */
export function leadCounts(rows, team) {
  const ours = (rows ?? []).filter((r) => r.team == null || team == null || r.team === team);
  const n = (/** @type {GroupKey} */ k) => ours.filter((r) => groupOf(r.status) === k).length;
  return { in: n("in"), out: n("out"), doubtful: n("doubtful"), again: n("again"), none: unanswered(asAsked(rows), team).length };
}

/**
 * The counts as the lead says them: "9 in · 2 out · 4 not answered", with
 * "1 doubtful" after the out and "1 asked again" at the end only when there
 * are any. Each part keeps its key, so a screen can mark it.
 * @param {ReturnType<typeof leadCounts>} c  @returns {{key: string, text: string}[]}
 */
export function leadParts(c) {
  return [
    { key: "in", text: `${c.in} in` },
    { key: "out", text: `${c.out} out` },
    c.doubtful ? { key: "doubtful", text: `${c.doubtful} doubtful` } : null,
    { key: "none", text: `${c.none} not answered` },
    c.again ? { key: "again", text: `${c.again} asked again` } : null,
  ].filter((p) => p !== null);
}

/** The parts joined, as one sentence. @param {ReturnType<typeof leadCounts>} c */
export const leadWords = (c) => leadParts(c).map((p) => p.text).join(" · ");

/**
 * The lead's one filled button: the next thing that moves the fixture on.
 * "Chase 4" while anyone asked has not answered; then "Pick the side", for a
 * reader who may pick it; otherwise none.
 * @param {ReturnType<typeof leadCounts>} c  @param {{mayPick: boolean}} o
 * @returns {{kind: "chase" | "pick", label: string} | null}
 */
export function leadAction(c, { mayPick }) {
  if (c.none > 0) return { kind: "chase", label: `Chase ${c.none}` };
  return mayPick ? { kind: "pick", label: "Pick the side" } : null;
}

/** The particles a surname may begin with, which a team sheet sorts past: "du Plessis" under P, "van der Merwe" under M. */
const PARTICLES = new Set(["du", "van", "der", "den", "de", "la", "le", "von", "da", "di", "dos", "das", "ten", "ter", "te"]);

/**
 * The key a boy is sorted by: his surname without its particles. The first
 * word is his initial or first name; the rest is the surname, its leading
 * particles dropped ("J du Plessis" → "Plessis", "A van der Merwe" →
 * "Merwe", "K Jansen van Rensburg" → "Jansen van Rensburg").
 * @param {string | null | undefined} n
 */
export function surnameKey(n) {
  const words = String(n ?? "").trim().split(/\s+/).filter(Boolean);
  const rest = words.length > 1 ? words.slice(1) : words;
  while (rest.length > 1 && PARTICLES.has(rest[0].toLowerCase())) rest.shift();
  return rest.join(" ");
}
const surname = surnameKey;
const byName = (/** @type {{name?: string | null}} */ a, /** @type {{name?: string | null}} */ b) =>
  surname(a.name).localeCompare(surname(b.name)) || String(a.name ?? "").localeCompare(String(b.name ?? ""));

/**
 * The boys of the side as groups. `answers` is the fixture's read by player id
 * (null with no fixture, or before the read answered: then one group, by name,
 * with no heading). A boy the read lists who is not among the roster's rows is
 * still drawn, under his answer. `frozen` keeps the group a boy was first read
 * in (slice 9); a boy it does not hold goes by his answer now.
 * @template {{id: string, name?: string | null}} P
 * @param {P[]} players  the side's roster rows
 * @param {Map<string, any> | null} answers
 * @param {Map<string, GroupKey> | null} [frozen]
 * @returns {{key: GroupKey | "side" | "unlisted", heading: string | null, rows: {player: P | {id: string, name: string}, answer: any | null}[]}[]}
 */
export function groupRows(players, answers, frozen = null) {
  const roster = [...(players ?? [])];
  if (!answers) return roster.length ? [{ key: "side", heading: null, rows: roster.sort(byName).map((p) => ({ player: p, answer: null })) }] : [];
  const seen = new Set(roster.map((p) => p.id));
  const extra = [...answers.values()].filter((a) => !seen.has(a.playerId)).map((a) => ({ id: a.playerId, name: a.name ?? "" }));
  const all = [...roster, ...extra].sort(byName);
  const listed = all.filter((p) => answers.has(p.id));
  const unlisted = all.filter((p) => !answers.has(p.id));
  return [...ANSWER_GROUPS.map((g) => ({
    key: /** @type {GroupKey | "unlisted"} */ (g.key), heading: g.heading,
    rows: listed.filter((p) => (frozen?.get(p.id) ?? groupOf(answers.get(p.id)?.status ?? null)) === g.key)
      .map((p) => ({ player: p, answer: answers.get(p.id) ?? null })),
  })), { key: UNLISTED_GROUP.key, heading: UNLISTED_GROUP.heading, rows: unlisted.map((p) => ({ player: p, answer: null })) }]
    .filter((g) => g.rows.length > 0);
}

const ARM = Object.freeze({ R: "Right-arm", L: "Left-arm" });
const PACE = Object.freeze({ F: "fast", M: "medium", S: "spin" });
// The live vocabulary (playing_role's CHECK), and the demonstration's.
const ROLE = Object.freeze({ batter: "batter", BAT: "batter", bowler: "bowler", BOWL: "bowler", allrounder: "allrounder", ALL: "allrounder", keeper: "keeper", WK: "keeper" });

/** How he bats, said honestly when nobody has said. @param {string | null | undefined} hand */
export const batWords = (hand) => hand === "R" ? "Right-hand" : hand === "L" ? "Left-hand" : "Hand not known yet";

/** What he bowls: the arm and the pace, each only where recorded. @param {string | null | undefined} arm @param {string | null | undefined} style */
export function bowlWords(arm, style) {
  const a = ARM[/** @type {keyof typeof ARM} */ (arm ?? "")], p = PACE[/** @type {keyof typeof PACE} */ (style ?? "")];
  if (a && p) return `${a} ${p}`;
  if (a) return `${a}, pace or spin not known yet`;
  if (p) return `${p[0].toUpperCase()}${p.slice(1)}, arm not known yet`;
  return "Not known yet";
}

/**
 * His role in words: "Right-hand bat", "Right-arm fast", "Wicketkeeper",
 * "All-rounder, left-arm spin". Never the short forms. Null when the roster
 * says nothing of it.
 * @param {{role?: string | null, batHand?: string | null, bowlArm?: string | null, bowlStyle?: string | null}} p
 */
export function roleWords(p) {
  const role = ROLE[/** @type {keyof typeof ROLE} */ (p?.role ?? "")];
  const arm = ARM[/** @type {keyof typeof ARM} */ (p?.bowlArm ?? "")];
  const pace = PACE[/** @type {keyof typeof PACE} */ (p?.bowlStyle ?? "")];
  const bowling = arm && pace ? `${arm} ${pace}` : null;
  switch (role) {
    case "batter": return p.batHand === "L" ? "Left-hand bat" : p.batHand === "R" ? "Right-hand bat" : "Batter, hand not known yet";
    case "keeper": return "Wicketkeeper";
    case "bowler": return bowling ?? "Bowler";
    case "allrounder": return bowling ? `All-rounder, ${bowling.toLowerCase()}` : "All-rounder";
    default: return null;
  }
}

/** "1 wicket", "12 wickets". @param {number} n */
const wickets = (n) => `${n} wicket${n === 1 ? "" : "s"}`;

/**
 * His one figure, in his role's voice, with the floor (slice 18):
 *   a batter or keeper   "Average 31.20 · from 14 innings, 212 balls", or "Average (8 balls: a guide, not a figure)"
 *   a bowler             "12 wickets · economy 5.25 · from 96 balls"
 *   an all-rounder       whichever he has faced or bowled more balls in
 * With nothing in his role but something in the other, that one; with
 * nothing at all, "No innings yet this season". A career read that failed:
 * "—" (its reason is said once, above the list). The demonstration's rows,
 * which carry no ball count, are said as they are.
 * @param {Record<string, any>} p  a roster row with its career figures merged (lib/live.js mergeCareer)
 * @param {{careerFailed?: boolean}} [o]
 * @returns {string}
 */
export function figureOf(p, { careerFailed = false } = {}) {
  if (careerFailed) return "—";
  const role = ROLE[/** @type {keyof typeof ROLE} */ (p?.role ?? "")];
  if (!p?.live) {
    // The demonstration: no balls behind its figures, so no floor to apply and no count to give.
    const bowl = role === "bowler" || (role === "allrounder" && Number(p?.wkts ?? 0) > 0);
    if (bowl && p?.wkts != null) return `${wickets(Number(p.wkts))}${p.econ != null ? ` · economy ${p.econ}` : ""}`;
    return p?.avg != null ? `Average ${p.avg}` : figureStates("coach").none;
  }
  const batted = Number(p.innings ?? 0) > 0;
  const bowled = Number(p.ballsBowled ?? 0) > 0;
  if (!batted && !bowled) return figureStates("coach").none;
  const bowlFirst = role === "bowler" || (role === "allrounder" && Number(p.ballsBowled ?? 0) > Number(p.ballsFaced ?? 0));
  const bowling = () => {
    const econ = rateWords("econ", p).words;
    return `${wickets(Number(p.wkts ?? 0))} · ${econ.charAt(0).toLowerCase()}${econ.slice(1)}`;
  };
  if (bowlFirst) return bowled ? bowling() : rateWords("avg", p).words;
  return batted ? rateWords("avg", p).words : bowling();
}

/**
 * Does this reader see a team-mate's health on Squad at all (K3, db/55; CSA
 * p52; §5: "a pupil's and a parent's view draw no fitness and no load")?
 * Staff who hold the injury status tier, never a guardian, a pupil's own
 * access or an enquiry, whatever they grant about their own boy. Layout, not
 * authority: the server masks the rows either way, and a reader this says no
 * to makes no request for them.
 * @param {string} role  the badge role
 */
export const seesStatusTier = (role) => !SUBJECT_SCOPED_ROLES.includes(role) && roleGrants(role, "medical.status.read");

/**
 * What a boy's row carries about his health and his load, for this reader: the
 * injured line only where `statusTier` (seesStatusTier), the load mark only
 * where `loadOn` (lib/loadChip.js mayReadLoad); otherwise neither, whatever
 * the maps hold. The injured line stands in place of the answer keys (§5);
 * the mark, a pace bowler's chip or slice 19's status line, stays in the
 * chip's place, unless it says what the injured line already does. The figure,
 * by figureOf().
 * @param {{id: string} & Record<string, any>} p
 * @param {{statusTier: boolean, loadOn: boolean, mark?: any, injured?: Map<string, string> | null, careerFailed?: boolean}} o
 *   mark: his mark already looked up (slice 19's sideLoadMarks, worded)
 */
export function rowExtras(p, { statusTier, loadOn, mark = null, injured = null, careerFailed = false }) {
  const line = statusTier ? injured?.get(p.id) ?? null : null;
  return { injured: line, mark: loadOn && !(line && mark?.text === line) ? mark ?? null : null, figure: figureOf(p, { careerFailed }) };
}

/**
 * What the side's board draws for this reader at this fixture (slice 20,
 * review): the lead and the answers on the rows only for a reader who reads
 * the answers (availability.read), at a fixture our side hosts or plays at
 * home (the read answers for the host's side, so an away fixture has no lead);
 * the keys only for one who also declares, signed in. A pupil, a scorer or the
 * principal gets the boys alone, and no availability request is made for him.
 * Layout, not authority: the server scopes the rows and refuses a declaration.
 * @param {string} role  @param {{mySide?: string | null} | null} match
 * @param {{signedIn: boolean, mayDo?: (role: string, capability: string) => boolean}} o
 * @returns {{lead: boolean, keys: boolean}}
 */
export function squadBoard(role, match, { signedIn, mayDo = roleGrants }) {
  const reads = mayDo(role, "availability.read");
  return { lead: !!match && reads && match.mySide !== "away", keys: reads && signedIn && mayDo(role, "availability.declare") };
}
