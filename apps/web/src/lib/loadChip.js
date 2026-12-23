/**
 * THE BOWLERS' LOAD CHIP, THE PLAIN PARTS (redesign slice 19,
 * docs/redesign/DESIGN_DIRECTION_SLICES.md §4; SCRBRD-110 §2.2).
 *
 * One chip, one of seven words, never a number that reads as a diagnosis, only
 * for those who may read it. This module decides what a chip SAYS and whether
 * a screen asks for the load at all; ui/loadChip.jsx draws it. The same words
 * on the coach's fixture, the team sheet's picker and Squad.
 *
 *   - The word is the server's (db/60 load_word()), one of seven, and nothing
 *     else: an unknown word draws no chip. Never the ratio behind it, never why
 *     a guideline applies, never whether a boy is monitored.
 *   - "Rising" and "spike" take the warning tone and a mark, so the signal is
 *     never colour alone; the other five are neutral. No chip is red (§11
 *     question 2: red means refused or out, and beside a name it reads as a
 *     diagnosis).
 *   - The limit is a second chip, in the match, from the directive's spell and
 *     the day's limit (the tightest of the directive's and the competition's,
 *     as the S2c signal reads it). At and past the day's limit it takes the
 *     warning tone and the mark (Kameel, 9 Dec). Never a personal guideline
 *     (SCRBRD-110 Q8).
 *   - A restricted boy shows his status line in place of the load chip: the
 *     status tier only, never the nature of an injury (D4).
 *
 * NOTHING HERE DECIDES WHAT ANYBODY MAY READ. The server's reads do that, per
 * boy, under player.workload.read. `mayReadLoad` decides only whether a screen
 * ASKS: a reader the load is not for makes no request and draws no chip.
 *
 * Pure: proved under plain node (apps/web/test/load-chip.test.mjs).
 */
import { SUBJECT_SCOPED_ROLES, roleGrants } from "@scrbrd/policy/roles";

/** SCRBRD-110 §2.2's fixed sentence: once under any list of chips. */
export const LOAD_SENTENCE = "A guide to a conversation, not a diagnosis.";

/** The seven words (db/60 load_word()). Anything else is not drawn. */
export const LOAD_WORDS = Object.freeze(["no load", "rested", "too little to say", "light", "steady", "rising", "spike"]);

/**
 * Each word's label, tone and mark. Five neutral; "rising" and "spike" in the
 * warning tone with a mark. "critical" (red) is not a tone a chip can take.
 * @type {Readonly<Record<string, {label: string, tone: "neutral" | "warning", mark: boolean}>>}
 */
export const LOAD_CHIP = Object.freeze({
  "no load":           Object.freeze({ label: "No load",           tone: "neutral", mark: false }),
  "rested":            Object.freeze({ label: "Rested",            tone: "neutral", mark: false }),
  "too little to say": Object.freeze({ label: "Too little to say", tone: "neutral", mark: false }),
  "light":             Object.freeze({ label: "Light",             tone: "neutral", mark: false }),
  "steady":            Object.freeze({ label: "Steady",            tone: "neutral", mark: false }),
  "rising":            Object.freeze({ label: "Rising",            tone: "warning", mark: true }),
  "spike":             Object.freeze({ label: "Spike",             tone: "warning", mark: true }),
});

const overs = (/** @type {number} */ n) => `${n} over${n === 1 ? "" : "s"}`;

/**
 * The week's count alone, "14 overs this week": a bowler whose word is not one
 * of the seven keeps his count, without a chip. @param {number | null | undefined} n
 */
export const weekCount = (n) => `${overs(Number.isInteger(n) && /** @type {number} */ (n) >= 0 ? /** @type {number} */ (n) : 0)} this week`;

/**
 * The load chip for one boy's week: "Steady · 14 overs this week", with
 * "(estimate)" after the word when a band from training or a scorebook is
 * inside the figure. Null for a word that is not one of the seven.
 * @param {{word?: string | null, overs?: number | null, estimate?: boolean} | null | undefined} r
 * @returns {{word: string, label: string, tone: "neutral" | "warning", mark: boolean, text: string} | null}
 */
export function loadChipOf(r) {
  const word = r?.word;
  if (typeof word !== "string" || !Object.hasOwn(LOAD_CHIP, word)) return null;
  const c = LOAD_CHIP[word];
  const n = Number.isInteger(r?.overs) && /** @type {number} */ (r?.overs) >= 0 ? /** @type {number} */ (r?.overs) : 0;
  return { word, label: c.label, tone: c.tone, mark: c.mark, text: `${c.label}${r?.estimate ? " (estimate)" : ""} · ${overs(n)} this week` };
}

/**
 * The chip from a `workload` row as lib/live.js adapts it, for a pace bowler
 * only (a spinner is under no directive and has no chip). Null otherwise.
 * @param {any} w
 */
export function loadChipOfRow(w) {
  if (!w || w.pace !== true) return null;
  return loadChipOf({ word: w.loadWord ?? null, overs: w.overs7d ?? 0, estimate: w.estimated7d === true });
}

/**
 * The day's limit for a boy, as S2c reads it (Kameel, 14 Oct, #141: tightest
 * wins): the directive's day for a pace bowler against the competition's day
 * for his band where the fixture's conditions name one. Null when neither does.
 * @param {{pace?: boolean, maxDay?: number | null, ageBand?: string | null}} d  a `bowler_day` row, adapted
 * @param {((band: string) => number | null) | null | undefined} docDayFor
 * @returns {{max: number, whose: "directive" | "competition"} | null}
 */
export function dayLimitOf(d, docDayFor) {
  const dir = d?.pace === true && d.maxDay != null ? d.maxDay : null;
  const doc = d?.ageBand && typeof docDayFor === "function" ? docDayFor(d.ageBand) : null;
  const max = dir == null ? doc : doc == null ? dir : Math.min(dir, doc);
  if (max == null) return null;
  return { max, whose: doc != null && (dir == null || doc < dir) ? "competition" : "directive" };
}

/**
 * The limit chips, in the match. The spell: "Spell 4 of 6" (overs in the open
 * spell, of the directive's spell). The day: "2 overs left today"; at the
 * limit, "At his limit for today"; past it, "Past his limit · 13 of 12". A
 * figure the reads did not give draws no chip.
 *
 * Tone (Kameel, 9 Dec: "Yes, warning tone"): at and past the day's limit take
 * the warning tone and the mark, as "rising" and "spike" do, never red; under
 * it, and every spell chip, stay neutral.
 * @param {{spell?: {overs: number, max: number | null} | null, day?: {overs: number, max: number | null} | null}} o
 * @returns {LimitChip[]}
 */
export function limitChips({ spell = null, day = null } = {}) {
  /** @type {LimitChip[]} */
  const out = [];
  if (spell && Number.isInteger(spell.overs) && Number.isInteger(spell.max) && /** @type {number} */ (spell.max) > 0) {
    const max = /** @type {number} */ (spell.max);
    out.push({ kind: "spell", state: spell.overs > max ? "past" : spell.overs === max ? "at" : "under", text: `Spell ${spell.overs} of ${max}`, tone: "neutral", mark: false });
  }
  const d = dayChip(day);
  if (d) out.push(d);
  return out;
}

/**
 * @typedef {{kind: "spell" | "day", state: "under" | "at" | "past", text: string, tone: "neutral" | "warning", mark: boolean}} LimitChip
 */

/**
 * The day's chip alone: the words the Coach tab's chip and the S2c signal
 * both say (Kameel, 9 Dec: "Both now"). Null without a count and a limit.
 * @param {{overs: number, max: number | null} | null | undefined} day
 * @returns {LimitChip | null}
 */
export function dayChip(day) {
  if (!day || !Number.isInteger(day.overs) || !Number.isInteger(day.max) || /** @type {number} */ (day.max) <= 0) return null;
  const max = /** @type {number} */ (day.max);
  const left = max - day.overs;
  return left > 0 ? { kind: "day", state: "under", text: `${overs(left)} left today`, tone: "neutral", mark: false }
    : left === 0 ? { kind: "day", state: "at", text: "At his limit for today", tone: "warning", mark: true }
    : { kind: "day", state: "past", text: `Past his limit · ${day.overs} of ${max}`, tone: "warning", mark: true };
}

/**
 * A restricted boy's status line, in place of his load chip: "Restricted ·
 * back Fri 4 Dec", from the status tier only. `dayWords` puts the date in
 * words (lib/format.js humanDay); with no date, "Restricted".
 * @param {string | null | undefined} back  @param {(d: string) => string} dayWords
 */
export function restrictedWords(back, dayWords) {
  const when = back ? dayWords(back) : null;
  return when && when !== "—" ? `Restricted · back ${when}` : "Restricted";
}

/**
 * THE RULE, once (Kameel, 9 Dec: "a restricted boy is never shown with a load
 * word"; 21 Dec: on Training too): a boy who is out has his status line and no
 * chip; any other has his chip. Squad, the player's page and Training all mark
 * a boy through here.
 * @template C
 * @param {C} chip  @param {{out: boolean, back: string | null}} status
 * @returns {{restricted: true, back: string | null} | {restricted: false, chip: C}}
 */
const markOf = (chip, { out, back }) => (out ? { restricted: true, back } : { restricted: false, chip });

/**
 * Each pace bowler's mark on a side's list (Squad, slice 19, Kameel 9 Dec:
 * "Read it now in 19"): his chip, or, where the side's next-fixture
 * `readiness` says the physio has him restricted AND this reader holds the
 * status tier (`status`, the cockpit's panels.status), his status line in its
 * place: the same rule as lib/cockpit.js stateOf, so Squad and the Coach tab
 * say the same of the same boy. With no readiness (none read, or it failed),
 * every boy has his chip, as the Coach tab draws them then.
 * @param {any[] | null | undefined} workload  the `workload` read, adapted
 * @param {any[] | null | undefined} readiness  the `readiness` read, adapted
 * @param {{status: boolean}} may
 * @returns {Map<string, {restricted: true, back: string | null} | {restricted: false, chip: NonNullable<ReturnType<typeof loadChipOf>>}>}
 */
export function sideLoadMarks(workload, readiness, may) {
  const answers = new Map((readiness ?? []).map((r) => [r.playerId, r]));
  /** @type {Map<string, any>} */
  const out = new Map();
  for (const w of workload ?? []) {
    const chip = loadChipOfRow(w);
    if (!chip) continue;
    const a = answers.get(w.playerId);
    out.set(w.playerId, markOf(chip, { out: may.status === true && a?.clinicallyRestricted === true, back: a?.returnDate ?? null }));
  }
  return out;
}

/**
 * What Squad draws for the side's load (Kameel, 9 Dec: "Hide the chips"): the
 * chips only once the side's next-fixture `readiness` has answered, so a
 * restricted boy is never shown with a load word. When the reader's grant does
 * not reach the read, or it failed: no chip at all, and one quiet line pointing
 * to the Coach tab. No next fixture: nothing. While it is asked: nothing yet.
 * Home or away alike: the read answers for each side's own boys (the match-day
 * walk, 16 Dec 2026; it answered for the host's team only, and an away week
 * drew the line).
 * @param {{nextEnd: "home" | "away" | null, mayAsk: boolean, readiness: any[] | null, done: boolean}} o
 * @returns {"chips" | "coach-tab" | "wait" | "none"}
 */
export function squadLoadView({ nextEnd, mayAsk, readiness, done }) {
  if (!nextEnd) return "none";
  if (!mayAsk) return "coach-tab";
  if (Array.isArray(readiness)) return "chips";
  return done ? "coach-tab" : "wait";
}

/** The quiet line in the chips' place on Squad. */
export const SQUAD_LOAD_ELSEWHERE = "The week's load is on the Coach tab.";

/**
 * Training's marks (Kameel, 21 Dec: "Hide it while he's injured, as Squad does
 * (one small change, using the check Squad already uses)"). Its panel lists
 * every side the reader coaches, with or without a next fixture, so a boy's
 * status comes from the `injury_status` read Squad already makes (whose, and
 * the return date; never the injury) and not from one fixture's `readiness`.
 *
 *   - An open injury: his status line, whatever he bowls.
 *   - None: his chip (null for a boy under no directive).
 *   - Not known: NO entry in the map, and the screen draws no load for him.
 *     That is every boy until the read has answered or when it failed or is
 *     switched off, and a boy whose status this reader may not read, since the
 *     server sends no row for him and no row would otherwise read as "fit".
 * @param {any[] | null | undefined} workload  the `workload` read, adapted
 * @param {{rows: any[], live?: boolean, loading?: boolean, error?: any, disabled?: any}} status  the `injury_status` read (useLive)
 * @param {(w: any) => boolean} mayKnow  may this reader read this boy's status (mayReadStatus)
 * @returns {Map<string, {restricted: true, back: string | null} | {restricted: false, chip: ReturnType<typeof loadChipOfRow>}>}
 */
export function trainingLoadMarks(workload, status, mayKnow) {
  /** @type {Map<string, any>} */
  const out = new Map();
  if (status.live !== true || status.loading || status.error || status.disabled) return out;
  for (const w of workload ?? []) {
    if (!mayKnow(w)) continue;
    const open = status.rows.filter((i) => i.player === w.playerId && i.open);
    // Back when the last of them ends; an injury with no return date leaves it unsaid.
    const back = open.every((i) => i.rtw) ? open.map((i) => i.rtw).sort().at(-1) ?? null : null;
    out.set(w.playerId, markOf(loadChipOfRow(w), { out: open.length > 0, back }));
  }
  return out;
}

/**
 * Training's rows in order: the boys with a load as the server sent them
 * (breaches and spikes first), then everybody else by name, so an injured
 * boy's place says nothing of his load.
 * @template {{playerId: string, name: string}} W
 * @param {W[]} workload  @param {ReturnType<typeof trainingLoadMarks>} known
 */
export function trainingLoadOrder(workload, known) {
  const all = workload.map((r) => ({ r, mark: known.get(r.playerId) ?? null }));
  const shown = all.filter(({ mark }) => mark && !mark.restricted);
  return { shown, marks: [...shown, ...all.filter((m) => !shown.includes(m)).sort((a, b) => a.r.name.localeCompare(b.r.name))] };
}

/** Why Training draws no load, under a read that did not answer. The same words for every boy. */
export const LOAD_NEEDS_STATUS = "The week's load is shown only once it is known who is injured.";

/**
 * May this person read this boy's injury status (medical.status.read), by one
 * assignment that covers him: his school and side, and him if it names anybody.
 * Fails closed: an assignment for a single fixture, or a family role that names
 * nobody, covers no one. So does a boy in no side now: the server hides the
 * injury of a boy who has left (db/116 injury_departed_cut), so no row about him
 * is not "fit". Layout, not authority: the server decides each row.
 * @param {{role: string, school: string | null, team: string | null, fixture?: string | null, subjects?: string[]}[] | null | undefined} assignments
 * @param {{playerId: string, school?: string | null, team?: string | null}} w  a `workload` row, adapted
 */
export function mayReadStatus(assignments, w) {
  if (!w.team) return false;
  return (assignments ?? []).some((a) => !!a?.role && !a.fixture && roleGrants(a.role, "medical.status.read")
    && (a.subjects?.length ? a.subjects.includes(w.playerId) : !SUBJECT_SCOPED_ROLES.includes(a.role))
    && (!a.school || a.school === w.school) && (!a.team || a.team === w.team));
}

/**
 * Does one of the person's assignments let a screen ASK for a side's load?
 * The cockpit's own rule (lib/cockpit.js cockpitGate, ADR 0001: one
 * assignment, never a union), for a side rather than a fixture: school- or
 * team-scoped, never one that names a person (a guardian, a pupil's own
 * access, an enquiry), covering the school and the team, and granting
 * player.workload.read. Fails closed: no assignments (a demonstration), no
 * school or no team, no chip and no request. Layout, not authority.
 * @param {{role: string, school: string | null, team: string | null, fixture?: string | null, subjects?: string[]}[] | null | undefined} assignments
 * @param {string | null | undefined} school  @param {string | null | undefined} team
 */
export function mayReadLoad(assignments, school, team) {
  if (!school || !team) return false;
  return (assignments ?? []).some((a) => !!a?.role && !SUBJECT_SCOPED_ROLES.includes(a.role) && !(a.subjects?.length > 0) && !a.fixture
    && a.school === school && (a.team == null || a.team === team) && roleGrants(a.role, "player.workload.read"));
}
